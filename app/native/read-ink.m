// Reads handwriting with the engine macOS has for the Pencil (CoreHandwriting, a private framework: a macOS update may
// take it away, and then this says so and the app hides the button). Own process, so a crash in it stops nothing else.
// In: one JSON object a line, {"id":1,"lines":[[[[x,y],...],...],...]}: lines of strokes of points.
// Out: {"ready":true} or {"ready":false} once, then {"id":1,"lines":["text",...]}. Keeps and logs nothing.
#import <Foundation/Foundation.h>
#import <dlfcn.h>
#import <objc/message.h>

static void say(NSDictionary *d) {
  NSData *j = [NSJSONSerialization dataWithJSONObject:d options:0 error:nil];
  fwrite(j.bytes, 1, j.length, stdout);
  fputc('\n', stdout);
  fflush(stdout);
}

static NSString *readLine(id reader, NSArray *strokes) {
  id drawing = [NSClassFromString(@"CHDrawing") new];
  SEL add = NSSelectorFromString(@"addPoint:"), end = NSSelectorFromString(@"endStroke");
  for (NSArray *stroke in strokes) {
    for (NSArray *p in stroke)
      ((void (*)(id, SEL, CGPoint))objc_msgSend)(drawing, add, CGPointMake([p[0] doubleValue], [p[1] doubleValue]));
    ((void (*)(id, SEL))objc_msgSend)(drawing, end);
  }
  id result = ((id(*)(id, SEL, id, id, id))objc_msgSend)(
      reader, NSSelectorFromString(@"textRecognitionResultForDrawing:options:shouldCancel:"), drawing, nil, nil);
  id text = result ? [result valueForKey:@"topTranscription"] : nil;
  return [text isKindOfClass:NSString.class] ? text : @"";
}

int main(void) {
  id reader = nil;
  @autoreleasepool {
    dlopen("/System/Library/PrivateFrameworks/CoreHandwriting.framework/CoreHandwriting", RTLD_NOW);
    Class kind = NSClassFromString(@"CHRecognizer");
    SEL make = NSSelectorFromString(@"initWithMode:locale:");
    @try {
      if ([kind instancesRespondToSelector:make] && NSClassFromString(@"CHDrawing"))
        reader = ((id(*)(id, SEL, int, id))objc_msgSend)([kind alloc], make, 2, // 2: sentences
                                                         [NSLocale localeWithLocaleIdentifier:@"en_US"]);
    } @catch (NSException *e) {
      reader = nil;
    }
    say(@{@"ready" : @(reader != nil)});
    if (!reader) return 1;
  }
  char *line = NULL;
  size_t room = 0;
  ssize_t n;
  while ((n = getline(&line, &room, stdin)) > 0) {
    @autoreleasepool {
      id ask = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:line length:n] options:0 error:nil];
      if (![ask isKindOfClass:NSDictionary.class]) continue;
      NSMutableArray *out = [NSMutableArray array];
      @try {
        for (NSArray *strokes in ask[@"lines"]) [out addObject:readLine(reader, strokes)];
      } @catch (NSException *e) {
        [out removeAllObjects];
      }
      say(@{@"id" : ask[@"id"] ?: @0, @"lines" : out});
    }
  }
  return 0;
}
