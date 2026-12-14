// Exercise the shipped Node-API binding without touching anyone's login keychain.
#import <Foundation/Foundation.h>
#import <Security/Security.h>

static NSMutableDictionary *saved;
static OSStatus testLookup(CFDictionaryRef query, CFTypeRef *result) {
    NSDictionary *args = (__bridge NSDictionary *)query;
    if (![args[(__bridge id)kSecAttrService] isEqual:@"OOton Photos"] ||
        ![args[(__bridge id)kSecReturnData] boolValue]) return errSecParam;
    NSString *account = args[(__bridge id)kSecAttrAccount];
    if ([account hasSuffix:@".Blocked"]) return errSecAuthFailed;
    @synchronized (NSObject.class) {
        NSData *data = saved[account];
        if (!data) return errSecItemNotFound;
        *result = CFBridgingRetain(data);
        return errSecSuccess;
    }
}
static OSStatus testAdd(CFDictionaryRef query, CFTypeRef *unused) {
    NSDictionary *args = (__bridge NSDictionary *)query;
    NSString *account = args[(__bridge id)kSecAttrAccount];
    NSData *data = args[(__bridge id)kSecValueData];
    if (![account hasPrefix:@"local.ooton.browser."] || data.length != 32) return errSecParam;
    @synchronized (NSObject.class) {
        if (!saved) saved = [NSMutableDictionary dictionary];
        if (saved[account]) return errSecDuplicateItem;
        saved[account] = [data copy];
        return errSecSuccess;
    }
}
#define SecItemCopyMatching testLookup
#define SecItemAdd testAdd
#include "../electron/photo-key.m"
