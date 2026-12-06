// kinelight-apptap — Kinelight's sound-mixer helper (macOS 14.2 or newer).
//
// Feeds: each is an output device and channel pair (the foyer, a second room…) with a mix of sources played into it —
// apps (Spotify, Apple Music, a browser…) and a copy of Kinelight's own sound — each at its own level. Uses Apple's
// Core Audio process taps. An app in any feed is muted at its own output while it's being played (it plays normally
// again when it's taken out, or this helper quits); Kinelight's own sound is copied, never muted, so the main output
// keeps playing as it always has. The first time, macOS asks for "System Audio Recording" for Kinelight.
//
// Driven by Kinelight's bridge over stdin / stdout, one JSON object per line:
//   in:  {"cmd":"list"}  → {"type":"list","apps":[…],"outputs":[…],"self":"<Kinelight's bundle id or empty>"}
//   in:  {"cmd":"set","feeds":[{"id":"2","output":"<device UID>","channel":0,"on":true,
//          "sources":[{"id":"1","bundle":"com.spotify.client","mute":true,"gain":0.8},{"id":"0","self":true,"gain":1}]}]}
//        → {"type":"feeds","feeds":{"2":{"status":"playing","sources":{"1":"tapped","0":"waiting"}}}}
//   in:  {"cmd":"gain","feed":"2","source":"1","gain":0.5}
//   out, ten times a second while any feed is on: {"type":"levels","levels":{"2":{"out":0.4,"src":{"1":0.3}}}}
// When stdin closes (the bridge has gone) every feed is stopped and the helper exits.
//
// Build:  xcrun clang -fobjc-arc -O2 -mmacosx-version-min=14.2 -framework Foundation -framework AppKit \
//           -framework CoreAudio apptap.m -o kinelight-apptap
#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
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

// ---------------------------------------------------------------- One feed: sources mixed into an output's channel pair

#define MAX_SRC 16
typedef struct {
  _Atomic float gain;      // the level wanted (set from the main thread)
  float applied;           // where the last buffer ended (audio thread only: ramps, so no clicks)
  _Atomic float peak;      // loudest sample since the meter last read it
  int buf;                 // index of its first input buffer, counted back from the end of the input list
  int split;               // one buffer per channel
  int channels;            // 1 or 2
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
  int first = (int)in->mNumberBuffers - f->tapBufs;
  const float *L[MAX_SRC], *R[MAX_SRC]; UInt32 ls[MAX_SRC], rs[MAX_SRC], frames = UINT32_MAX;
  float from[MAX_SRC], to[MAX_SRC], peak[MAX_SRC];
  for (int k = 0; k < f->nsrc; k++) {
    SrcRT *s = &f->src[k];
    const AudioBuffer *a = &in->mBuffers[first + s->buf];
    if (s->split && s->channels >= 2) {
      const AudioBuffer *b = &in->mBuffers[first + s->buf + 1];
      L[k] = a->mData; R[k] = b->mData; ls[k] = rs[k] = 1; frames = MIN(frames, MIN(a->mDataByteSize, b->mDataByteSize) / sizeof(float));
    } else {
      UInt32 nch = MAX(1u, a->mNumberChannels);
      L[k] = a->mData; R[k] = nch >= 2 ? (const float *)a->mData + 1 : a->mData; ls[k] = rs[k] = nch;
      frames = MIN(frames, a->mDataByteSize / (sizeof(float) * nch));
    }
    from[k] = s->applied; to[k] = atomic_load_explicit(&s->gain, memory_order_relaxed); peak[k] = 0;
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
- (NSString *)bundleOf:(Source *)s { return s.isSelf ? selfBundle() : s.bundle; }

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
  NSMutableDictionary *objsBy = [NSMutableDictionary dictionary];
  _rt = calloc(1, sizeof(FeedRT));
  _rt->outChannel = firstCh;
  int bufs = 0;
  for (Source *s in self.sources) {
    if (_rt->nsrc >= MAX_SRC) break;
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
    r->channels = 2; r->split = 0;
    AudioObjectPropertyAddress fa = addr(kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal);
    AudioStreamBasicDescription fmt = {0}; UInt32 fs = sizeof(fmt);
    if (AudioObjectGetPropertyData(tap, &fa, 0, NULL, &fs, &fmt) == noErr) {
      r->channels = (int)MAX(1u, MIN(2u, fmt.mChannelsPerFrame));
      r->split = (fmt.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0;
    }
    r->buf = bufs; bufs += (r->split && r->channels >= 2) ? 2 : 1;
    atomic_store(&r->gain, s.gain); r->applied = s.gain;
    _rt->nsrc++;
    [mixed addObject:s.sid]; [tapUIDs addObject:uid]; objsBy[s.sid] = objs;
  }
  _rt->tapBufs = bufs;
  self.mixed = mixed; self.tappedObjs = objsBy;
  if (!mixed.count) { [self stop]; self.mixed = @[]; self.tappedObjs = @{}; self.status = @"waiting"; return; }

  NSMutableArray *tapList = [NSMutableArray array];
  for (NSString *uid in tapUIDs) [tapList addObject:@{ @(kAudioSubTapUIDKey): uid, @(kAudioSubTapDriftCompensationKey): @YES }];
  NSDictionary *d = @{
    @(kAudioAggregateDeviceNameKey): @"Kinelight feed",
    @(kAudioAggregateDeviceUIDKey): [NSString stringWithFormat:@"kinelight.apptap.%@", NSUUID.UUID.UUIDString],
    @(kAudioAggregateDeviceMainSubDeviceKey): self.output,
    @(kAudioAggregateDeviceIsPrivateKey): @YES,
    @(kAudioAggregateDeviceIsStackedKey): @NO,
    @(kAudioAggregateDeviceTapAutoStartKey): @YES,
    @(kAudioAggregateDeviceSubDeviceListKey): @[ @{ @(kAudioSubDeviceUIDKey): self.output } ],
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
  for (Source *s in self.sources) {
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
  BOOL changed = !self.running || deviceForUID(self.output) != _outDev;
  if (!changed) for (Source *s in self.sources) {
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
      s.mute = x[@"mute"] ? [x[@"mute"] boolValue] : YES; s.gain = gainOf(x[@"gain"]);
      if (s.isSelf || s.bundle.length) [srcs addObject:s];
    }
    [keep addObject:fid];
    Feed *f = feeds[fid];
    NSString *(^shape)(NSArray<Source *> *) = ^NSString *(NSArray<Source *> *a) { NSMutableArray *k = [NSMutableArray array]; for (Source *s in a) [k addObject:[NSString stringWithFormat:@"%@|%@|%d|%d", s.sid, s.bundle, s.isSelf, s.mute]]; return [k componentsJoinedByString:@","]; };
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
  if ([cmd isEqualToString:@"list"]) say(@{ @"type": @"list", @"apps": appList(), @"outputs": outputList(), @"self": selfBundle() });
  else if ([cmd isEqualToString:@"set"] && [m[@"feeds"] isKindOfClass:NSArray.class]) setFeeds(m[@"feeds"]);
  else if ([cmd isEqualToString:@"gain"]) [feeds[str(m[@"feed"])] setGain:gainOf(m[@"gain"]) forSource:str(m[@"source"])];
}

static void stopAll(void) { for (Feed *f in feeds.allValues) [f stop]; }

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
