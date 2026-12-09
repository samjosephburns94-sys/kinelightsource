// kinelight-apptap — Kinelight's sound-mixer helper (macOS 14.2 or newer).
//
// Feeds: each is an output device and channel pair (the foyer, a second room…) with a mix of sources played into it —
// apps (Spotify, Apple Music, a browser…), a copy of Kinelight's own sound, and inputs (a microphone, a line in: one
// channel, or a pair) — each at its own level. Uses Apple's
// Core Audio process taps. An app in any feed is muted at its own output while it's being played (it plays normally
// again when it's taken out, or this helper quits); Kinelight's own sound is copied, never muted, so the main output
// keeps playing as it always has. The first time, macOS asks for "System Audio Recording" for Kinelight.
//
// Driven by Kinelight's bridge over stdin / stdout, one JSON object per line:
//   in:  {"cmd":"list"}  → {"type":"list","apps":[…],"outputs":[…],"inputs":[…],"mic":"granted|ask|denied","self":"<Kinelight's bundle id or empty>"}
//   in:  {"cmd":"set","feeds":[{"id":"2","output":"<device UID>","channel":0,"on":true,
//          "sources":[{"id":"1","bundle":"com.spotify.client","mute":true,"gain":0.8},{"id":"0","self":true,"gain":1},
//                     {"id":"3","input":"<input device UID>","channel":0,"stereo":false,"gain":1}]}]}
//        → {"type":"feeds","feeds":{"2":{"status":"playing","sources":{"1":"tapped","0":"waiting","3":"input"}}}}
//        (an input can also be "no-input": its device isn't there, "no-mic": microphone access is off, "rate": its
//         device can't run at the output's sample rate)
//   in:  {"cmd":"gain","feed":"2","source":"1","gain":0.5}
//   out, ten times a second while any feed is on: {"type":"levels","levels":{"2":{"out":0.4,"src":{"1":0.3}}}}
// When stdin closes (the bridge has gone) every feed is stopped and the helper exits.
//
// Build:  xcrun clang -fobjc-arc -O2 -mmacosx-version-min=14.2 -framework Foundation -framework AppKit \
//           -framework CoreAudio -framework AVFoundation apptap.m -o kinelight-apptap
#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <AVFoundation/AVFoundation.h>
#include <signal.h>
#include <unistd.h>
#include <dispatch/dispatch.h>
#include <stdatomic.h>

// ---------------------------------------------------------------- Core Audio property helpers

static AudioObjectPropertyAddress addr(AudioObjectPropertySelector sel, AudioObjectPropertyScope scope) {
  AudioObjectPropertyAddress a = { sel, scope, kAudioObjectPropertyElementMain };
  return a;
}

static NSArray<NSNumber *> *objectList(AudioObjectID obj, AudioObjectPropertySelector sel) {
  AudioObjectPropertyAddress a = addr(sel, kAudioObjectPropertyScopeGlobal);
  UInt32 size = 0;
  if (AudioObjectGetPropertyDataSize(obj, &a, 0, NULL, &size) != noErr || size == 0) return @[];
  UInt32 n = size / sizeof(AudioObjectID);
  AudioObjectID *ids = calloc(n, sizeof(AudioObjectID));
  NSMutableArray *out = [NSMutableArray array];
  if (AudioObjectGetPropertyData(obj, &a, 0, NULL, &size, ids) == noErr) {
    n = size / sizeof(AudioObjectID);
    for (UInt32 i = 0; i < n; i++) [out addObject:@(ids[i])];
  }
  free(ids);
  return out;
}

static NSString *stringProp(AudioObjectID obj, AudioObjectPropertySelector sel) {
  AudioObjectPropertyAddress a = addr(sel, kAudioObjectPropertyScopeGlobal);
  CFStringRef s = NULL;
  UInt32 size = sizeof(s);
  if (AudioObjectGetPropertyData(obj, &a, 0, NULL, &size, &s) != noErr || !s) return nil;
  return (__bridge_transfer NSString *)s;
}

static UInt32 u32Prop(AudioObjectID obj, AudioObjectPropertySelector sel, UInt32 fallback) {
  AudioObjectPropertyAddress a = addr(sel, kAudioObjectPropertyScopeGlobal);
  UInt32 v = 0, size = sizeof(v);
  if (AudioObjectGetPropertyData(obj, &a, 0, NULL, &size, &v) != noErr) return fallback;
  return v;
}

static int channelCount(AudioObjectID dev, AudioObjectPropertyScope scope) {
  AudioObjectPropertyAddress a = addr(kAudioDevicePropertyStreamConfiguration, scope);
  UInt32 size = 0;
  if (AudioObjectGetPropertyDataSize(dev, &a, 0, NULL, &size) != noErr || size == 0) return 0;
  AudioBufferList *abl = malloc(size);
  int total = 0;
  if (AudioObjectGetPropertyData(dev, &a, 0, NULL, &size, abl) == noErr)
    for (UInt32 i = 0; i < abl->mNumberBuffers; i++) total += (int)abl->mBuffers[i].mNumberChannels;
  free(abl);
  return total;
}

// ---------------------------------------------------------------- What's on this Mac

typedef struct { AudioObjectID obj; pid_t pid; BOOL output; } ProcInfo;

/** Every process Core Audio knows about: its audio object, bundle id, and whether it's making sound right now. */
static NSArray<NSDictionary *> *audioProcesses(void) {
  NSMutableArray *out = [NSMutableArray array];
  pid_t me = getpid();
  for (NSNumber *n in objectList(kAudioObjectSystemObject, kAudioHardwarePropertyProcessObjectList)) {
    AudioObjectID o = n.unsignedIntValue;
    pid_t pid = (pid_t)u32Prop(o, kAudioProcessPropertyPID, 0);
    if (pid == me || pid == getppid()) continue;
    NSString *bundle = stringProp(o, kAudioProcessPropertyBundleID);
    if (!bundle.length) continue;
    [out addObject:@{ @"obj": @(o), @"pid": @(pid), @"bundle": bundle, @"output": @(u32Prop(o, kAudioProcessPropertyIsRunningOutput, 0) != 0) }];
  }
  return out;
}

/** The audio objects belonging to an app: its own bundle id, and its helpers (com.google.Chrome.helper…). */
static NSArray<NSNumber *> *objectsFor(NSString *bundle, NSArray<NSDictionary *> *procs, BOOL *anyOutput) {
  NSMutableArray *out = [NSMutableArray array];
  NSString *prefix = [bundle stringByAppendingString:@"."];
  if (anyOutput) *anyOutput = NO;
  for (NSDictionary *p in procs) {
    NSString *b = p[@"bundle"];
    if ([b isEqualToString:bundle] || [b hasPrefix:prefix]) {
      [out addObject:p[@"obj"]];
      if (anyOutput && [p[@"output"] boolValue]) *anyOutput = YES;
    }
  }
  return [out sortedArrayUsingSelector:@selector(compare:)];
}

/** The apps to offer: one entry per running app that Core Audio knows, helpers folded into their app. */
static NSArray *appList(void) {
  NSArray *procs = audioProcesses();
  NSArray<NSRunningApplication *> *running = NSWorkspace.sharedWorkspace.runningApplications;
  NSMutableDictionary<NSString *, NSMutableDictionary *> *apps = [NSMutableDictionary dictionary];
  NSString *me = NSBundle.mainBundle.executablePath.stringByResolvingSymlinksInPath ?: @"";
  for (NSDictionary *p in procs) {
    NSString *b = p[@"bundle"];
    if ([b hasPrefix:@"com.github.Electron"]) continue;
    NSRunningApplication *owner = nil;
    for (NSRunningApplication *r in running) {
      NSString *rb = r.bundleIdentifier;
      if (!rb.length) continue;
      if ([b isEqualToString:rb] || [b hasPrefix:[rb stringByAppendingString:@"."]]) { if (!owner || rb.length > owner.bundleIdentifier.length) owner = r; }
    }
    // Background system services (no app of their own on screen) aren't offered.
    if (!owner || owner.activationPolicy == NSApplicationActivationPolicyProhibited) continue;
    // Nor is Kinelight itself: the app this helper lives inside.
    if (owner.bundleURL.path.length && [me hasPrefix:[owner.bundleURL.path stringByAppendingString:@"/"]]) continue;
    NSString *key = owner.bundleIdentifier;
    NSMutableDictionary *a = apps[key];
    if (!a) a = apps[key] = [@{ @"bundle": key, @"name": owner.localizedName ?: key, @"playing": @NO } mutableCopy];
    if ([p[@"output"] boolValue]) a[@"playing"] = @YES;
  }
  return [apps.allValues sortedArrayUsingComparator:^NSComparisonResult(NSDictionary *x, NSDictionary *y) { return [x[@"name"] localizedCaseInsensitiveCompare:y[@"name"]]; }];
}

static AudioObjectID deviceForUID(NSString *uid) {
  for (NSNumber *n in objectList(kAudioObjectSystemObject, kAudioHardwarePropertyDevices)) {
    if ([stringProp(n.unsignedIntValue, kAudioDevicePropertyDeviceUID) isEqualToString:uid]) return n.unsignedIntValue;
  }
  return kAudioObjectUnknown;
}

/** Output devices: name, UID and how many output channels (for the 1–2, 3–4… choice). Our own devices are left out. */
static NSArray *outputList(void) {
  NSMutableArray *out = [NSMutableArray array];
  for (NSNumber *n in objectList(kAudioObjectSystemObject, kAudioHardwarePropertyDevices)) {
    AudioObjectID d = n.unsignedIntValue;
    NSString *uid = stringProp(d, kAudioDevicePropertyDeviceUID);
    if (!uid.length || [uid hasPrefix:@"kinelight.apptap"]) continue;
    int ch = channelCount(d, kAudioObjectPropertyScopeOutput);
    if (ch <= 0) continue;
    [out addObject:@{ @"uid": uid, @"name": stringProp(d, kAudioObjectPropertyName) ?: uid, @"channels": @(ch) }];
  }
  return out;
}

/** Input devices (microphones, interfaces' inputs): name, UID and how many input channels. Our own devices are left out. */
static NSArray *inputList(void) {
  NSMutableArray *out = [NSMutableArray array];
  for (NSNumber *n in objectList(kAudioObjectSystemObject, kAudioHardwarePropertyDevices)) {
    AudioObjectID d = n.unsignedIntValue;
    NSString *uid = stringProp(d, kAudioDevicePropertyDeviceUID);
    if (!uid.length || [uid hasPrefix:@"kinelight.apptap"] || [uid hasPrefix:@"CADefaultDeviceAggregate"]) continue;
    int ch = channelCount(d, kAudioObjectPropertyScopeInput);
    if (ch <= 0) continue;
    [out addObject:@{ @"uid": uid, @"name": stringProp(d, kAudioObjectPropertyName) ?: uid, @"channels": @(ch) }];
  }
  return out;
}

/** The input buffers a device has (their channel counts, in order). */
static NSArray<NSNumber *> *inputBuffers(AudioObjectID dev) {
  NSMutableArray *out = [NSMutableArray array];
  AudioObjectPropertyAddress a = addr(kAudioDevicePropertyStreamConfiguration, kAudioObjectPropertyScopeInput);
  UInt32 size = 0;
  if (AudioObjectGetPropertyDataSize(dev, &a, 0, NULL, &size) != noErr || size == 0) return out;
  AudioBufferList *abl = malloc(size);
  if (AudioObjectGetPropertyData(dev, &a, 0, NULL, &size, abl) == noErr)
    for (UInt32 i = 0; i < abl->mNumberBuffers; i++) [out addObject:@((int)abl->mBuffers[i].mNumberChannels)];
  free(abl);
  return out;
}

/** Where a device's input channel `ch` (from 0) is: which of its buffers, which channel in it, and that buffer's width. */
static BOOL inputSlot(NSArray<NSNumber *> *bufs, int ch, int *buf, int *c, int *width) {
  int seen = 0;
  for (NSUInteger i = 0; i < bufs.count; i++) {
    int n = bufs[i].intValue;
    if (ch < seen + n) { *buf = (int)i; *c = ch - seen; *width = MAX(1, n); return YES; }
    seen += n;
  }
  return NO;
}

static Float64 sampleRate(AudioObjectID dev) {
  AudioObjectPropertyAddress a = addr(kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal);
  Float64 r = 0; UInt32 size = sizeof(r);
  if (AudioObjectGetPropertyData(dev, &a, 0, NULL, &size, &r) != noErr) return 0;
  return r;
}
/** Put an input device on the output's sample rate (an aggregate device needs them the same). YES if it is now. */
static BOOL matchRate(AudioObjectID dev, Float64 want) {
  if (want <= 0) return YES;
  Float64 r = sampleRate(dev);
  if (fabs(r - want) < 1) return YES;
  AudioObjectPropertyAddress a = addr(kAudioDevicePropertyNominalSampleRate, kAudioObjectPropertyScopeGlobal);
  AudioObjectSetPropertyData(dev, &a, 0, NULL, sizeof(want), &want);
  for (int i = 0; i < 20 && fabs(sampleRate(dev) - want) >= 1; i++) usleep(10000);
  return fabs(sampleRate(dev) - want) < 1;
}

/** Microphone access for Kinelight: inputs are silent without it. */
static NSString *micStatus(void) {
  switch ([AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio]) {
    case AVAuthorizationStatusAuthorized: return @"granted";
    case AVAuthorizationStatusNotDetermined: return @"ask";
    default: return @"denied";
  }
}
static void restartAll(void);
static BOOL micAsked = NO;
static void askMic(void) {
  if (micAsked || ![micStatus() isEqualToString:@"ask"]) return;
  micAsked = YES;
  [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted) {
    (void)granted;
    dispatch_async(dispatch_get_main_queue(), ^{ restartAll(); });
  }];
}

// ---------------------------------------------------------------- One feed: sources mixed into an output's channel pair

#define MAX_SRC 16
typedef struct {
  _Atomic float gain;      // the level wanted (set from the main thread)
  float applied;           // where the last buffer ended (audio thread only: ramps, so no clicks)
  _Atomic float peak;      // loudest sample since the meter last read it
  int tap;                 // 1: a tap (its buffers are counted from the first tap buffer); 0: an input (from the start)
  int lb, lc, lw;          // left: which input buffer, which channel in it, how many channels that buffer has
  int rb, rc, rw;          // right (the same as left for one channel)
} SrcRT;
typedef struct {
  int outChannel;          // first output channel, from 0
  int nsrc;
  int tapBufs;             // input buffers that belong to the taps (the last ones of the list)
  _Atomic float outPeak;
  SrcRT src[MAX_SRC];
} FeedRT;

static OSStatus ioproc(AudioObjectID dev, const AudioTimeStamp *now, const AudioBufferList *in, const AudioTimeStamp *inTime,
                       AudioBufferList *out, const AudioTimeStamp *outTime, void *ctx) {
  FeedRT *f = (FeedRT *)ctx;
  if (!in || !out || out->mNumberBuffers == 0 || f->nsrc == 0 || (int)in->mNumberBuffers < f->tapBufs) return noErr;
  // The taps are the last input streams, in the order they were added (the output device's own inputs come first).
  // Inputs (microphones…) are counted from the start of the list.
  int nb = (int)in->mNumberBuffers, first = nb - f->tapBufs;
  const float *L[MAX_SRC], *R[MAX_SRC]; UInt32 ls[MAX_SRC], rs[MAX_SRC], frames = UINT32_MAX;
  float from[MAX_SRC], to[MAX_SRC], peak[MAX_SRC];
  for (int k = 0; k < f->nsrc; k++) {
    SrcRT *s = &f->src[k];
    from[k] = s->applied; to[k] = atomic_load_explicit(&s->gain, memory_order_relaxed); peak[k] = 0;
    L[k] = R[k] = NULL; ls[k] = rs[k] = 1;
    int lb = (s->tap ? first : 0) + s->lb, rb = (s->tap ? first : 0) + s->rb;
    if (lb < 0 || rb < 0 || lb >= nb || rb >= nb) continue;
    const AudioBuffer *a = &in->mBuffers[lb], *b = &in->mBuffers[rb];
    if (!a->mData || !b->mData) continue;
    UInt32 aw = (UInt32)MAX(1, (int)a->mNumberChannels), bw = (UInt32)MAX(1, (int)b->mNumberChannels);
    if (s->lc >= (int)aw || s->rc >= (int)bw) continue;
    L[k] = (const float *)a->mData + s->lc; R[k] = (const float *)b->mData + s->rc; ls[k] = aw; rs[k] = bw;
    frames = MIN(frames, MIN(a->mDataByteSize / (sizeof(float) * aw), b->mDataByteSize / (sizeof(float) * bw)));
  }
  if (frames == UINT32_MAX || frames == 0) return noErr;
  float outPeak = 0;
  int base = 0;
  for (UInt32 b = 0; b < out->mNumberBuffers; b++) {
    AudioBuffer *ob = &out->mBuffers[b];
    int nch = (int)MAX(1u, ob->mNumberChannels);
    float *dst = (float *)ob->mData;
    if (dst) for (int c = 0; c < nch; c++) {
      int ch = base + c;
      if (ch != f->outChannel && ch != f->outChannel + 1) continue;
      BOOL left = ch == f->outChannel;
      UInt32 n = MIN(frames, ob->mDataByteSize / (sizeof(float) * (UInt32)nch));
      for (UInt32 i = 0; i < n; i++) {
        float t = (float)(i + 1) / (float)n, sum = 0;
        for (int k = 0; k < f->nsrc; k++) {
          const float *src = left ? L[k] : R[k];
          if (!src) continue;
          float v = src[i * (left ? ls[k] : rs[k])] * (from[k] + (to[k] - from[k]) * t);
          float a = fabsf(v); if (a > peak[k]) peak[k] = a;
          sum += v;
        }
        dst[i * nch + c] = sum;
        float a = fabsf(sum); if (a > outPeak) outPeak = a;
      }
    }
    base += nch;
  }
  for (int k = 0; k < f->nsrc; k++) {
    SrcRT *s = &f->src[k]; s->applied = to[k];
    if (peak[k] > atomic_load_explicit(&s->peak, memory_order_relaxed)) atomic_store_explicit(&s->peak, peak[k], memory_order_relaxed);
  }
  if (outPeak > atomic_load_explicit(&f->outPeak, memory_order_relaxed)) atomic_store_explicit(&f->outPeak, outPeak, memory_order_relaxed);
  return noErr;
}

/** The app this helper lives inside (Kinelight), so its own sound can be copied. Empty in the browser version. */
static NSString *selfBundle(void) {
  NSString *me = NSBundle.mainBundle.executablePath.stringByResolvingSymlinksInPath ?: @"";
  for (NSRunningApplication *r in NSWorkspace.sharedWorkspace.runningApplications) {
    NSString *p = r.bundleURL.path;
    if (p.length && r.bundleIdentifier.length && [me hasPrefix:[p stringByAppendingString:@"/"]]) return r.bundleIdentifier;
  }
  return @"";
}

@interface Source : NSObject
@property (copy) NSString *sid, *bundle;
/** An input: its device, its first channel (from 0), and whether it's a pair. */
@property (copy) NSString *inputUID;
@property int inChannel;
@property BOOL stereo;
@property BOOL isSelf, mute;
@property float gain;
@property double lastSound;
@end
@implementation Source @end

@interface Feed : NSObject
@property (copy) NSString *fid, *output, *status, *error;
@property int channel;
@property BOOL on;
@property (strong) NSMutableArray<Source *> *sources;
/** Which sources are in the running mix, and the audio objects each was tapped with (to see when they change). */
@property (strong) NSArray<NSString *> *mixed;
@property (strong) NSDictionary<NSString *, NSArray *> *tappedObjs;
/** Which input devices were there when the mix was built (to see when one comes or goes), and inputs that couldn't be used. */
@property (copy) NSString *inputSig;
@property (strong) NSDictionary<NSString *, NSString *> *inputTrouble;
@property double startedAt, failedAt;
@end

@implementation Feed {
  NSMutableArray<NSNumber *> *_taps;
  AudioObjectID _agg, _outDev;
  AudioDeviceIOProcID _proc;
  FeedRT *_rt;
}

- (instancetype)init { if ((self = [super init])) { _taps = [NSMutableArray array]; _sources = [NSMutableArray array]; } return self; }
- (BOOL)running { return _proc != NULL; }
- (NSString *)bundleOf:(Source *)s { return s.inputUID.length ? @"" : s.isSelf ? selfBundle() : s.bundle; }
/** The input devices the sources want that are on this Mac now. */
- (NSString *)presentInputs {
  NSMutableArray *k = [NSMutableArray array];
  for (Source *s in self.sources) if (s.inputUID.length) [k addObject:[NSString stringWithFormat:@"%@=%d", s.inputUID, deviceForUID(s.inputUID) != kAudioObjectUnknown]];
  return [k componentsJoinedByString:@","];
}

- (void)setGain:(float)g forSource:(NSString *)sid {
  for (Source *s in self.sources) if ([s.sid isEqualToString:sid]) s.gain = g;
  if (!_rt) return;
  NSUInteger k = [self.mixed indexOfObject:sid];
  if (k != NSNotFound && k < (NSUInteger)_rt->nsrc) atomic_store_explicit(&_rt->src[k].gain, g, memory_order_relaxed);
}

/** Peaks since last asked: the feed's output, and each source in the mix. */
- (NSDictionary *)takePeaks:(double)now {
  if (!_rt) return @{ @"out": @0, @"src": @{} };
  NSMutableDictionary *src = [NSMutableDictionary dictionary];
  for (NSUInteger k = 0; k < self.mixed.count && k < (NSUInteger)_rt->nsrc; k++) {
    float p = atomic_exchange_explicit(&_rt->src[k].peak, 0.0f, memory_order_relaxed);
    src[self.mixed[k]] = @(p);
    if (p > 0.0005f) for (Source *s in self.sources) if ([s.sid isEqualToString:self.mixed[k]]) s.lastSound = now;
  }
  return @{ @"out": @(atomic_exchange_explicit(&_rt->outPeak, 0.0f, memory_order_relaxed)), @"src": src };
}

- (void)fail:(NSString *)why { [self stop]; self.status = @"error"; self.error = why; self.failedAt = CFAbsoluteTimeGetCurrent(); }

/** Build the mix: a tap for each source whose app is making sound (or could), all into one device with the output. */
- (void)start {
  [self stop];
  self.error = nil;
  if (!self.on) { self.status = @"off"; return; }
  _outDev = deviceForUID(self.output);
  if (_outDev == kAudioObjectUnknown) { self.status = @"no-output"; return; }
  int outCh = channelCount(_outDev, kAudioObjectPropertyScopeOutput);
  int firstCh = self.channel;
  if (firstCh + 1 >= outCh && outCh > 1) firstCh = MAX(0, outCh - 2);   // a pair the device no longer has: its last pair
  NSArray *procs = audioProcesses();
  NSMutableArray *mixed = [NSMutableArray array], *tapUIDs = [NSMutableArray array];
  NSMutableDictionary *objsBy = [NSMutableDictionary dictionary], *trouble = [NSMutableDictionary dictionary];
  _rt = calloc(1, sizeof(FeedRT));
  _rt->outChannel = firstCh;
  self.inputSig = [self presentInputs];
  // Inputs: their devices join the output in the mix device (the output first: it keeps the time). The mix device's
  // input buffers are each device's own, one device after another, then the taps.
  NSMutableArray<NSString *> *subUIDs = [NSMutableArray arrayWithObject:self.output];
  NSMutableDictionary<NSString *, NSNumber *> *bufBase = [NSMutableDictionary dictionary];
  NSMutableDictionary<NSString *, NSArray *> *bufsOf = [NSMutableDictionary dictionary];
  int inBufs = 0;
  { NSArray *b = inputBuffers(_outDev); bufBase[self.output] = @0; bufsOf[self.output] = b; inBufs = (int)b.count; }
  BOOL wantsInput = NO;
  Float64 rate = sampleRate(_outDev);
  for (Source *s in self.sources) {
    if (!s.inputUID.length) continue;
    wantsInput = YES;
    if (bufBase[s.inputUID]) continue;   // the output device's own inputs, or a device already added
    AudioObjectID d = deviceForUID(s.inputUID);
    if (d == kAudioObjectUnknown) continue;
    if (!matchRate(d, rate)) { trouble[s.inputUID] = @"rate"; continue; }
    NSArray *b = inputBuffers(d);
    bufBase[s.inputUID] = @(inBufs); bufsOf[s.inputUID] = b; inBufs += (int)b.count;
    [subUIDs addObject:s.inputUID];
  }
  if (wantsInput) askMic();
  int bufs = 0;
  for (Source *s in self.sources) {
    if (_rt->nsrc >= MAX_SRC) break;
    if (s.inputUID.length) {
      NSNumber *base = bufBase[s.inputUID];
      int lb = 0, lc = 0, lw = 1, rb = 0, rc = 0, rw = 1;
      if (!base || !inputSlot(bufsOf[s.inputUID], s.inChannel, &lb, &lc, &lw)) continue;
      rb = lb; rc = lc; rw = lw;
      if (s.stereo) inputSlot(bufsOf[s.inputUID], s.inChannel + 1, &rb, &rc, &rw);   // no second channel: both sides the first
      SrcRT *r = &_rt->src[_rt->nsrc];
      r->tap = 0; r->lb = base.intValue + lb; r->lc = lc; r->lw = lw; r->rb = base.intValue + rb; r->rc = rc; r->rw = rw;
      atomic_store(&r->gain, s.gain); r->applied = s.gain;
      _rt->nsrc++;
      [mixed addObject:s.sid];
      continue;
    }
    NSString *bundle = [self bundleOf:s];
    if (!bundle.length) continue;
    NSArray *objs = objectsFor(bundle, procs, NULL);
    if (!objs.count) continue;
    CATapDescription *desc = [[CATapDescription alloc] initStereoMixdownOfProcesses:objs];
    desc.name = [NSString stringWithFormat:@"Kinelight %@", bundle];
    // Apps go quiet at their own output while they're in a feed; Kinelight's own sound is only copied.
    desc.muteBehavior = (s.mute && !s.isSelf) ? CATapMutedWhenTapped : CATapUnmuted;
    @try { [desc setValue:@YES forKey:@"privateTap"]; } @catch (NSException *e) { /* only hides the tap from other apps */ }
    AudioObjectID tap = kAudioObjectUnknown;
    OSStatus err = AudioHardwareCreateProcessTap(desc, &tap);
    if (err != noErr || tap == kAudioObjectUnknown) { [self fail:[NSString stringWithFormat:@"tap %d", (int)err]]; return; }
    [_taps addObject:@(tap)];
    NSString *uid = stringProp(tap, kAudioTapPropertyUID);
    if (!uid.length) { [self fail:@"tap uid"]; return; }
    SrcRT *r = &_rt->src[_rt->nsrc];
    int channels = 2, split = 0;
    AudioObjectPropertyAddress fa = addr(kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal);
    AudioStreamBasicDescription fmt = {0}; UInt32 fs = sizeof(fmt);
    if (AudioObjectGetPropertyData(tap, &fa, 0, NULL, &fs, &fmt) == noErr) {
      channels = (int)MAX(1u, MIN(2u, fmt.mChannelsPerFrame));
      split = (fmt.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0;
    }
    // A tap's buffers are counted from the first tap buffer: one buffer per channel, or both in one.
    r->tap = 1;
    if (split && channels >= 2) { r->lb = bufs; r->lc = 0; r->lw = 1; r->rb = bufs + 1; r->rc = 0; r->rw = 1; bufs += 2; }
    else { r->lb = r->rb = bufs; r->lw = r->rw = channels; r->lc = 0; r->rc = channels >= 2 ? 1 : 0; bufs += 1; }
    atomic_store(&r->gain, s.gain); r->applied = s.gain;
    _rt->nsrc++;
    [mixed addObject:s.sid]; [tapUIDs addObject:uid]; objsBy[s.sid] = objs;
  }
  _rt->tapBufs = bufs;
  self.mixed = mixed; self.tappedObjs = objsBy; self.inputTrouble = trouble;
  if (!mixed.count) { [self stop]; self.mixed = @[]; self.tappedObjs = @{}; self.inputTrouble = trouble; self.status = @"waiting"; return; }

  NSMutableArray *subList = [NSMutableArray arrayWithObject:@{ @(kAudioSubDeviceUIDKey): self.output }];
  for (NSUInteger i = 1; i < subUIDs.count; i++) [subList addObject:@{ @(kAudioSubDeviceUIDKey): subUIDs[i], @(kAudioSubDeviceDriftCompensationKey): @YES }];
  NSMutableArray *tapList = [NSMutableArray array];
  for (NSString *uid in tapUIDs) [tapList addObject:@{ @(kAudioSubTapUIDKey): uid, @(kAudioSubTapDriftCompensationKey): @YES }];
  NSDictionary *d = @{
    @(kAudioAggregateDeviceNameKey): @"Kinelight feed",
    @(kAudioAggregateDeviceUIDKey): [NSString stringWithFormat:@"kinelight.apptap.%@", NSUUID.UUID.UUIDString],
    @(kAudioAggregateDeviceMainSubDeviceKey): self.output,
    @(kAudioAggregateDeviceIsPrivateKey): @YES,
    @(kAudioAggregateDeviceIsStackedKey): @NO,
    @(kAudioAggregateDeviceTapAutoStartKey): @YES,
    @(kAudioAggregateDeviceSubDeviceListKey): subList,
    @(kAudioAggregateDeviceTapListKey): tapList,
  };
  AudioObjectID agg = kAudioObjectUnknown;
  OSStatus err = AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)d, &agg);
  if (err != noErr || agg == kAudioObjectUnknown) { [self fail:[NSString stringWithFormat:@"device %d", (int)err]]; return; }
  _agg = agg;
  AudioDeviceIOProcID proc = NULL;
  err = AudioDeviceCreateIOProcID(agg, ioproc, _rt, &proc);
  if (err != noErr || !proc) { [self fail:[NSString stringWithFormat:@"io %d", (int)err]]; return; }
  _proc = proc;
  err = AudioDeviceStart(agg, proc);
  if (err != noErr) { [self fail:[NSString stringWithFormat:@"start %d", (int)err]]; return; }
  self.status = @"playing";
  double now = CFAbsoluteTimeGetCurrent();
  self.startedAt = now; for (Source *s in self.sources) s.lastSound = now;
}

- (void)stop {
  if (_agg != kAudioObjectUnknown && _proc) { AudioDeviceStop(_agg, _proc); AudioDeviceDestroyIOProcID(_agg, _proc); }
  _proc = NULL;
  if (_agg != kAudioObjectUnknown) AudioHardwareDestroyAggregateDevice(_agg);
  _agg = kAudioObjectUnknown;
  for (NSNumber *t in _taps) AudioHardwareDestroyProcessTap(t.unsignedIntValue);
  [_taps removeAllObjects];
  if (_rt) { free(_rt); _rt = NULL; }
  self.mixed = @[]; self.tappedObjs = @{};
}

/** What each source is doing: in the mix, waiting for its app, or in the mix but silent (permission). */
- (NSDictionary *)sourceStatus:(NSArray *)procs {
  NSMutableDictionary *st = [NSMutableDictionary dictionary];
  double now = CFAbsoluteTimeGetCurrent();
  NSString *mic = micStatus();
  for (Source *s in self.sources) {
    if (s.inputUID.length) {
      NSString *why = self.inputTrouble[s.inputUID];
      if (deviceForUID(s.inputUID) == kAudioObjectUnknown) st[s.sid] = @"no-input";
      else if (why) st[s.sid] = why;
      else if ([mic isEqualToString:@"denied"]) st[s.sid] = @"no-mic";
      else st[s.sid] = [self.mixed containsObject:s.sid] ? @"input" : @"waiting";
      continue;
    }
    NSString *bundle = [self bundleOf:s];
    if (s.isSelf && !bundle.length) { st[s.sid] = @"no-self"; continue; }
    if (![self.mixed containsObject:s.sid]) { st[s.sid] = @"waiting"; continue; }
    BOOL sounding = NO; objectsFor(bundle, procs, &sounding);
    st[s.sid] = (sounding && now - s.lastSound > 3 && now - self.startedAt > 3) ? @"silent" : @"tapped";
  }
  return st;
}

/** Once a second: an app opened, quit or restarted, or the output went away — the mix is rebuilt. */
- (void)check:(NSArray *)procs {
  if (!self.on) { if (self.running) [self stop]; self.status = @"off"; return; }
  if (!self.running && [self.status isEqualToString:@"error"] && CFAbsoluteTimeGetCurrent() - self.failedAt < 10) return;
  if (deviceForUID(self.output) == kAudioObjectUnknown) { if (self.running) [self stop]; self.status = @"no-output"; return; }
  BOOL changed = !self.running || deviceForUID(self.output) != _outDev || ![[self presentInputs] isEqualToString:self.inputSig ?: @""];
  if (!changed) for (Source *s in self.sources) {
    if (s.inputUID.length) continue;
    NSString *bundle = [self bundleOf:s];
    NSArray *objs = bundle.length ? objectsFor(bundle, procs, NULL) : @[];
    NSArray *was = self.tappedObjs[s.sid] ?: @[];
    if (![objs isEqualToArray:was]) { changed = YES; break; }
  }
  if (changed) [self start];
}
@end

// ---------------------------------------------------------------- The conversation with the bridge

static NSMutableDictionary<NSString *, Feed *> *feeds;

static void say(NSDictionary *msg) {
  NSData *d = [NSJSONSerialization dataWithJSONObject:msg options:0 error:nil];
  if (!d) return;
  fwrite(d.bytes, 1, d.length, stdout); fputc('\n', stdout); fflush(stdout);
}

static NSDictionary *feedReport(void) {
  NSArray *procs = audioProcesses();
  NSMutableDictionary *r = [NSMutableDictionary dictionary];
  for (Feed *f in feeds.allValues) {
    NSMutableDictionary *e = [@{ @"status": f.status ?: @"off", @"sources": [f sourceStatus:procs] } mutableCopy];
    if (f.error) e[@"error"] = f.error;
    r[f.fid] = e;
  }
  return r;
}
static NSString *lastReport = nil;
static void sendFeeds(BOOL always) {
  NSDictionary *r = feedReport();
  NSString *k = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:r options:NSJSONWritingSortedKeys error:nil] encoding:NSUTF8StringEncoding];
  if (!always && [k isEqualToString:lastReport]) return;
  lastReport = k;
  say(@{ @"type": @"feeds", @"feeds": r });
}

static NSString *str(id v) { return [v isKindOfClass:NSString.class] ? v : (v ? [NSString stringWithFormat:@"%@", v] : @""); }
static float gainOf(id v) { return MAX(0.f, MIN(16.f, [v floatValue])); }

static void setFeeds(NSArray *list) {
  NSMutableSet *keep = [NSMutableSet set];
  for (NSDictionary *w in list) {
    if (![w isKindOfClass:NSDictionary.class]) continue;
    NSString *fid = str(w[@"id"]), *output = str(w[@"output"]);
    int channel = MAX(0, [w[@"channel"] intValue]);
    BOOL on = [w[@"on"] boolValue] && output.length;
    NSMutableArray<Source *> *srcs = [NSMutableArray array];
    for (NSDictionary *x in ([w[@"sources"] isKindOfClass:NSArray.class] ? w[@"sources"] : @[])) {
      if (![x isKindOfClass:NSDictionary.class]) continue;
      Source *s = [Source new]; s.sid = str(x[@"id"]); s.bundle = str(x[@"bundle"]); s.isSelf = [x[@"self"] boolValue];
      s.inputUID = str(x[@"input"]); s.inChannel = MAX(0, [x[@"channel"] intValue]); s.stereo = [x[@"stereo"] boolValue];
      s.mute = x[@"mute"] ? [x[@"mute"] boolValue] : YES; s.gain = gainOf(x[@"gain"]);
      if (s.isSelf || s.bundle.length || s.inputUID.length) [srcs addObject:s];
    }
    [keep addObject:fid];
    Feed *f = feeds[fid];
    NSString *(^shape)(NSArray<Source *> *) = ^NSString *(NSArray<Source *> *a) { NSMutableArray *k = [NSMutableArray array]; for (Source *s in a) [k addObject:[NSString stringWithFormat:@"%@|%@|%d|%d|%@|%d|%d", s.sid, s.bundle, s.isSelf, s.mute, s.inputUID, s.inChannel, s.stereo]]; return [k componentsJoinedByString:@","]; };
    BOOL fresh = !f || ![f.output isEqualToString:output] || f.channel != channel || f.on != on || ![shape(f.sources) isEqualToString:shape(srcs)];
    if (!f) { f = [Feed new]; f.fid = fid; feeds[fid] = f; }
    if (fresh) { f.output = output; f.channel = channel; f.on = on; f.sources = srcs; [f start]; }
    else for (Source *s in srcs) [f setGain:s.gain forSource:s.sid];
  }
  for (NSString *fid in feeds.allKeys) if (![keep containsObject:fid]) { [feeds[fid] stop]; [feeds removeObjectForKey:fid]; }
  sendFeeds(YES);
}

static void handle(NSData *line) {
  NSDictionary *m = [NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
  if (![m isKindOfClass:NSDictionary.class]) return;
  NSString *cmd = m[@"cmd"];
  if ([cmd isEqualToString:@"list"]) say(@{ @"type": @"list", @"apps": appList(), @"outputs": outputList(), @"inputs": inputList(), @"mic": micStatus(), @"self": selfBundle() });
  else if ([cmd isEqualToString:@"set"] && [m[@"feeds"] isKindOfClass:NSArray.class]) setFeeds(m[@"feeds"]);
  else if ([cmd isEqualToString:@"gain"]) [feeds[str(m[@"feed"])] setGain:gainOf(m[@"gain"]) forSource:str(m[@"source"])];
}

static void stopAll(void) { for (Feed *f in feeds.allValues) [f stop]; }
/** Microphone access answered: build every feed again (their inputs were silent). */
static void restartAll(void) { for (Feed *f in feeds.allValues) [f start]; sendFeeds(YES); }

static void onSignal(int s) { (void)s; dispatch_async(dispatch_get_main_queue(), ^{ stopAll(); exit(0); }); }

int main(void) {
  @autoreleasepool {
    feeds = [NSMutableDictionary dictionary];
    signal(SIGPIPE, SIG_IGN);
    signal(SIGTERM, onSignal); signal(SIGINT, onSignal);
    say(@{ @"type": @"hello", @"version": @2 });
    [NSThread detachNewThreadWithBlock:^{
      char *buf = NULL; size_t cap = 0; ssize_t n;
      while ((n = getline(&buf, &cap, stdin)) > 0) {
        NSData *d = [NSData dataWithBytes:buf length:(NSUInteger)n];
        dispatch_async(dispatch_get_main_queue(), ^{ handle(d); });
      }
      dispatch_async(dispatch_get_main_queue(), ^{ stopAll(); exit(0); });
    }];
    __block int ticks = 0;
    dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
    dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC), 100 * NSEC_PER_MSEC, 10 * NSEC_PER_MSEC);
    dispatch_source_set_event_handler(timer, ^{
      if (!feeds.count) return;
      NSMutableDictionary *lv = [NSMutableDictionary dictionary];
      double now = CFAbsoluteTimeGetCurrent();
      for (Feed *f in feeds.allValues) lv[f.fid] = [f takePeaks:now];
      say(@{ @"type": @"levels", @"levels": lv });
      if (++ticks % 10 == 0) {
        NSArray *procs = audioProcesses();
        for (Feed *f in feeds.allValues) [f check:procs];
        sendFeeds(NO);
      }
    });
    dispatch_resume(timer);
    [[NSRunLoop mainRunLoop] run];
  }
  return 0;
}
