#import <Foundation/Foundation.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <dispatch/dispatch.h>

// macOS owns both the prompt and verification. The shell receives only the exit status.
int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 2) return 2;
        LAContext *context = [[LAContext alloc] init];
        if (![context canEvaluatePolicy:LAPolicyDeviceOwnerAuthentication error:nil]) return 2;
        NSString *reason = [NSString stringWithUTF8String:argv[1]];
        dispatch_semaphore_t done = dispatch_semaphore_create(0);
        __block BOOL authenticated = NO;
        [context evaluatePolicy:LAPolicyDeviceOwnerAuthentication
                localizedReason:reason
                          reply:^(BOOL success, NSError *error) {
                              authenticated = success;
                              dispatch_semaphore_signal(done);
                          }];
        dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
        return authenticated ? 0 : 1;
    }
}
