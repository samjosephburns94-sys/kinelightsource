// kinelight-apptap — Kinelight's app-audio helper (macOS 14.2 or newer).
//
// Takes the sound of one app (Spotify, Apple Music, a browser…) away from where it normally plays and plays it on a
// chosen output device and channel pair instead, at a chosen level. Uses Apple's Core Audio process taps: the app is
// muted at its own output while it is being taken, and plays normally again as soon as the route stops (or this helper
// quits). The first time, macOS asks for "System Audio Recording" for Kinelight.
//
// Driven by Kinelight's bridge over stdin / stdout, one JSON object per line:
//   in:  {"cmd":"list"}                                   → {"type":"list","apps":[…],"outputs":[…]}
//   in:  {"cmd":"set","routes":[{"id":"1","bundle":"com.spotify.client","output":"<device UID>","channel":0,"gain":1,"on":true}]}
//                                                          → {"type":"routes","routes":{"1":{"status":"playing"}}}
//   out, ten times a second while any route is on:         {"type":"levels","levels":{"1":0.42}}
// When stdin closes (the bridge has gone) every route is stopped and the helper exits.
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

// ---------------------------------------------------------------- One route: an app → an output's channel pair

typedef struct {
  _Atomic float gain;      // the level wanted (set from the main thread)
  float applied;           // the level the last buffer ended at (audio thread only: ramps, so no clicks)
  _Atomic float peak;      // loudest sample since the meter last read it
  int outChannel;          // first output channel, from 0
  int tapChannels;         // 1 or 2
  BOOL tapSplit;           // the tap gives one buffer per channel
} RT;

static OSStatus ioproc(AudioObjectID dev, const AudioTimeStamp *now, const AudioBufferList *in, const AudioTimeStamp *inTime,
                       AudioBufferList *out, const AudioTimeStamp *outTime, void *ctx) {
  RT *rt = (RT *)ctx;
  if (!in || !out || in->mNumberBuffers == 0 || out->mNumberBuffers == 0) return noErr;
  // The tap is the last input stream(s): the output device's own inputs, if it has any, come first.
  const AudioBuffer *last = &in->mBuffers[in->mNumberBuffers - 1];
  const float *l = NULL, *r = NULL; UInt32 ls = 1, rs = 1, frames = 0;
  if (rt->tapSplit && rt->tapChannels >= 2 && in->mNumberBuffers >= 2) {
    const AudioBuffer *lb = &in->mBuffers[in->mNumberBuffers - 2];
    l = lb->mData; r = last->mData; frames = MIN(lb->mDataByteSize, last->mDataByteSize) / sizeof(float);
  } else {
    UInt32 nch = MAX(1u, last->mNumberChannels);
    l = last->mData; r = nch >= 2 ? (const float *)last->mData + 1 : last->mData; ls = rs = nch;
    frames = last->mDataByteSize / (sizeof(float) * nch);
  }
  if (!l || !r || frames == 0) return noErr;
  float target = atomic_load_explicit(&rt->gain, memory_order_relaxed), from = rt->applied, peak = 0;
  int base = 0;
  for (UInt32 b = 0; b < out->mNumberBuffers; b++) {
    AudioBuffer *ob = &out->mBuffers[b];
    int nch = (int)MAX(1u, ob->mNumberChannels);
    for (int c = 0; c < nch; c++) {
      int ch = base + c;
      if (ch != rt->outChannel && ch != rt->outChannel + 1) continue;
      const float *src = ch == rt->outChannel ? l : r; UInt32 step = ch == rt->outChannel ? ls : rs;
      float *dst = (float *)ob->mData; if (!dst) continue;
      UInt32 n = MIN(frames, ob->mDataByteSize / (sizeof(float) * (UInt32)nch));
      for (UInt32 i = 0; i < n; i++) {
        float g = from + (target - from) * ((float)(i + 1) / (float)n);
        float v = src[i * step] * g;
        dst[i * nch + c] = v;
        float a = fabsf(v); if (a > peak) peak = a;
      }
    }
    base += nch;
  }
  rt->applied = target;
  if (peak > atomic_load_explicit(&rt->peak, memory_order_relaxed)) atomic_store_explicit(&rt->peak, peak, memory_order_relaxed);
  return noErr;
}

@interface Route : NSObject
@property (copy) NSString *rid, *bundle, *output, *status, *error;
@property int channel;
@property float gain;
@property BOOL on;
@property (strong) NSArray<NSNumber *> *tapped;
@property double lastSound, startedAt, failedAt;
@end

@implementation Route {
  AudioObjectID _tap, _agg;
  AudioDeviceIOProcID _proc;
  AudioObjectID _outDev;
  RT *_rt;
}

- (BOOL)running { return _proc != NULL; }

- (void)setLevel:(float)g { self.gain = g; if (_rt) atomic_store_explicit(&_rt->gain, g, memory_order_relaxed); }

- (float)takePeak { if (!_rt) return 0; return atomic_exchange_explicit(&_rt->peak, 0.0f, memory_order_relaxed); }

- (void)fail:(NSString *)why { [self stop]; self.status = @"error"; self.error = why; self.failedAt = CFAbsoluteTimeGetCurrent(); }

/** Make the tap and the device it plays through, and start it. Leaves status "waiting" if the app has no sound yet. */
- (void)start {
  [self stop];
  self.error = nil;
  if (!self.on) { self.status = @"off"; return; }
  _outDev = deviceForUID(self.output);
  if (_outDev == kAudioObjectUnknown) { self.status = @"no-output"; return; }
  int outCh = channelCount(_outDev, kAudioObjectPropertyScopeOutput);
  int firstCh = self.channel;
  if (firstCh + 1 >= outCh && outCh > 1) firstCh = MAX(0, outCh - 2);   // a pair the device no longer has: its last pair
  NSArray *objs = objectsFor(self.bundle, audioProcesses(), NULL);
  if (!objs.count) { self.status = @"waiting"; return; }

  CATapDescription *desc = [[CATapDescription alloc] initStereoMixdownOfProcesses:objs];
  desc.name = [NSString stringWithFormat:@"Kinelight %@", self.bundle];
  desc.muteBehavior = CATapMutedWhenTapped;   // the app goes quiet at its own output only while Kinelight plays it
  @try { [desc setValue:@YES forKey:@"privateTap"]; } @catch (NSException *e) { /* only hides the tap from other apps */ }
  AudioObjectID tap = kAudioObjectUnknown;
  OSStatus err = AudioHardwareCreateProcessTap(desc, &tap);
  if (err != noErr || tap == kAudioObjectUnknown) { [self fail:[NSString stringWithFormat:@"tap %d", (int)err]]; return; }
  _tap = tap;
  NSString *tapUID = stringProp(tap, kAudioTapPropertyUID);
  if (!tapUID.length) { [self fail:@"tap uid"]; return; }

  _rt = calloc(1, sizeof(RT));
  atomic_store(&_rt->gain, self.gain); _rt->applied = self.gain;
  _rt->outChannel = firstCh; _rt->tapChannels = 2; _rt->tapSplit = NO;
  AudioObjectPropertyAddress fa = addr(kAudioTapPropertyFormat, kAudioObjectPropertyScopeGlobal);
  AudioStreamBasicDescription fmt = {0}; UInt32 fs = sizeof(fmt);
  if (AudioObjectGetPropertyData(tap, &fa, 0, NULL, &fs, &fmt) == noErr) {
    _rt->tapChannels = (int)MAX(1u, MIN(2u, fmt.mChannelsPerFrame));
    _rt->tapSplit = (fmt.mFormatFlags & kAudioFormatFlagIsNonInterleaved) != 0;
  }

  NSDictionary *d = @{
    @(kAudioAggregateDeviceNameKey): [NSString stringWithFormat:@"Kinelight %@", self.bundle],
    @(kAudioAggregateDeviceUIDKey): [NSString stringWithFormat:@"kinelight.apptap.%@", NSUUID.UUID.UUIDString],
    @(kAudioAggregateDeviceMainSubDeviceKey): self.output,
    @(kAudioAggregateDeviceIsPrivateKey): @YES,
    @(kAudioAggregateDeviceIsStackedKey): @NO,
    @(kAudioAggregateDeviceTapAutoStartKey): @YES,
    @(kAudioAggregateDeviceSubDeviceListKey): @[ @{ @(kAudioSubDeviceUIDKey): self.output } ],
    @(kAudioAggregateDeviceTapListKey): @[ @{ @(kAudioSubTapUIDKey): tapUID, @(kAudioSubTapDriftCompensationKey): @YES } ],
  };
  AudioObjectID agg = kAudioObjectUnknown;
  err = AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)d, &agg);
  if (err != noErr || agg == kAudioObjectUnknown) { [self fail:[NSString stringWithFormat:@"device %d", (int)err]]; return; }
  _agg = agg;
  AudioDeviceIOProcID proc = NULL;
  err = AudioDeviceCreateIOProcID(agg, ioproc, _rt, &proc);
  if (err != noErr || !proc) { [self fail:[NSString stringWithFormat:@"io %d", (int)err]]; return; }
  _proc = proc;
  err = AudioDeviceStart(agg, proc);
  if (err != noErr) { [self fail:[NSString stringWithFormat:@"start %d", (int)err]]; return; }
  self.tapped = objs;
  self.status = @"playing";
  self.startedAt = self.lastSound = CFAbsoluteTimeGetCurrent();
}

- (void)stop {
  if (_agg != kAudioObjectUnknown && _proc) { AudioDeviceStop(_agg, _proc); AudioDeviceDestroyIOProcID(_agg, _proc); }
  _proc = NULL;
  if (_agg != kAudioObjectUnknown) AudioHardwareDestroyAggregateDevice(_agg);
  _agg = kAudioObjectUnknown;
  if (_tap != kAudioObjectUnknown) AudioHardwareDestroyProcessTap(_tap);
  _tap = kAudioObjectUnknown;
  if (_rt) { free(_rt); _rt = NULL; }
  self.tapped = nil;
}

/** Once a second: the app quit or restarted, a new helper of it started making sound, or the output went away. */
- (void)check:(NSArray *)procs {
  if (!self.on) { if (self.running) [self stop]; self.status = @"off"; return; }
  BOOL sounding = NO;
  NSArray *objs = objectsFor(self.bundle, procs, &sounding);
  // Not running: try again (after an error, every 10 s).
  if (!self.running) { if ([self.status isEqualToString:@"error"] && CFAbsoluteTimeGetCurrent() - self.failedAt < 10) return; [self start]; return; }
  if (deviceForUID(self.output) != _outDev) { [self stop]; self.status = @"no-output"; return; }
  if (!objs.count) { [self stop]; self.status = @"waiting"; return; }
  if (![objs isEqualToArray:self.tapped]) { [self start]; return; }
  double now = CFAbsoluteTimeGetCurrent();
  // The app says it's playing but nothing arrives: almost always the System Audio Recording permission.
  self.status = (sounding && now - self.lastSound > 3 && now - self.startedAt > 3) ? @"silent" : @"playing";
}
@end

// ---------------------------------------------------------------- The conversation with the bridge

static NSMutableDictionary<NSString *, Route *> *routes;

static void say(NSDictionary *msg) {
  NSData *d = [NSJSONSerialization dataWithJSONObject:msg options:0 error:nil];
  if (!d) return;
  fwrite(d.bytes, 1, d.length, stdout); fputc('\n', stdout); fflush(stdout);
}

static void sendRoutes(void) {
  NSMutableDictionary *r = [NSMutableDictionary dictionary];
  for (Route *x in routes.allValues) r[x.rid] = x.error ? @{ @"status": x.status ?: @"off", @"error": x.error } : @{ @"status": x.status ?: @"off" };
  say(@{ @"type": @"routes", @"routes": r });
}

static void setRoutes(NSArray *list) {
  NSMutableSet *keep = [NSMutableSet set];
  for (NSDictionary *w in list) {
    if (![w isKindOfClass:NSDictionary.class]) continue;
    NSString *rid = [NSString stringWithFormat:@"%@", w[@"id"]];
    NSString *bundle = [w[@"bundle"] isKindOfClass:NSString.class] ? w[@"bundle"] : @"";
    NSString *output = [w[@"output"] isKindOfClass:NSString.class] ? w[@"output"] : @"";
    int channel = MAX(0, [w[@"channel"] intValue]);
    float gain = MAX(0.f, MIN(8.f, [w[@"gain"] floatValue]));
    BOOL on = [w[@"on"] boolValue] && bundle.length && output.length;
    [keep addObject:rid];
    Route *r = routes[rid];
    BOOL fresh = !r || ![r.bundle isEqualToString:bundle] || ![r.output isEqualToString:output] || r.channel != channel || r.on != on;
    if (!r) { r = [Route new]; r.rid = rid; routes[rid] = r; }
    [r setLevel:gain];
    if (fresh) { r.bundle = bundle; r.output = output; r.channel = channel; r.on = on; [r start]; }
  }
  for (NSString *rid in routes.allKeys) if (![keep containsObject:rid]) { [routes[rid] stop]; [routes removeObjectForKey:rid]; }
  sendRoutes();
}

static void handle(NSData *line) {
  NSDictionary *m = [NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
  if (![m isKindOfClass:NSDictionary.class]) return;
  NSString *cmd = m[@"cmd"];
  if ([cmd isEqualToString:@"list"]) say(@{ @"type": @"list", @"apps": appList(), @"outputs": outputList() });
  else if ([cmd isEqualToString:@"set"] && [m[@"routes"] isKindOfClass:NSArray.class]) setRoutes(m[@"routes"]);
  else if ([cmd isEqualToString:@"gain"]) { Route *r = routes[[NSString stringWithFormat:@"%@", m[@"id"]]]; [r setLevel:MAX(0.f, MIN(8.f, [m[@"gain"] floatValue]))]; }
}

static void stopAll(void) { for (Route *r in routes.allValues) [r stop]; }

static void onSignal(int s) { (void)s; dispatch_async(dispatch_get_main_queue(), ^{ stopAll(); exit(0); }); }

int main(void) {
  @autoreleasepool {
    routes = [NSMutableDictionary dictionary];
    signal(SIGPIPE, SIG_IGN);
    signal(SIGTERM, onSignal); signal(SIGINT, onSignal);
    say(@{ @"type": @"hello", @"version": @1 });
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
      if (!routes.count) return;
      NSMutableDictionary *lv = [NSMutableDictionary dictionary];
      double now = CFAbsoluteTimeGetCurrent();
      for (Route *r in routes.allValues) { float p = [r takePeak]; if (p > 0.0005f) r.lastSound = now; lv[r.rid] = @(p); }
      say(@{ @"type": @"levels", @"levels": lv });
      if (++ticks % 10 == 0) {
        NSArray *procs = audioProcesses();
        NSDictionary *before = [NSDictionary dictionaryWithObjects:[routes.allValues valueForKey:@"status"] forKeys:[routes.allValues valueForKey:@"rid"]];
        for (Route *r in routes.allValues) [r check:procs];
        NSDictionary *after = [NSDictionary dictionaryWithObjects:[routes.allValues valueForKey:@"status"] forKeys:[routes.allValues valueForKey:@"rid"]];
        if (![before isEqualToDictionary:after]) sendRoutes();
      }
    });
    dispatch_resume(timer);
    [[NSRunLoop mainRunLoop] run];
  }
  return 0;
}
