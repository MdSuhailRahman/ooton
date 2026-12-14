// Main-process Node-API binding for the per-profile photo key. The login
// Keychain owns the key, independent of Chromium's legacy Safe Storage item.
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <node_api.h>

typedef struct {
    char profile[37];
    bool create;
    uint8_t bytes[32];
    OSStatus status;
    napi_async_work work;
    napi_deferred result;
} Request;

static OSStatus readKey(NSDictionary *attributes, uint8_t *bytes) {
    NSMutableDictionary *query = [attributes mutableCopy];
    query[(__bridge id)kSecReturnData] = @YES;
    query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
    CFTypeRef result = NULL;
    OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &result);
    if (status != errSecSuccess) return status;
    NSData *data = CFBridgingRelease(result);
    if (![data isKindOfClass:NSData.class] || data.length != 32) return errSecDecode;
    [data getBytes:bytes length:32];
    return errSecSuccess;
}

static void fetch(napi_env env, void *context) {
    Request *req = context;
    @autoreleasepool {
        NSString *profile = [NSString stringWithUTF8String:req->profile];
        NSDictionary *attributes = @{
            (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
            (__bridge id)kSecAttrService: @"OOton Photos",
            (__bridge id)kSecAttrAccount: [@"local.ooton.browser." stringByAppendingString:profile]
        };
        req->status = readKey(attributes, req->bytes);
        if (req->status != errSecItemNotFound || !req->create) return;
        NSMutableData *data = [NSMutableData dataWithLength:32];
        req->status = SecRandomCopyBytes(kSecRandomDefault, data.length, data.mutableBytes);
        if (req->status != errSecSuccess) return;
        NSMutableDictionary *item = [attributes mutableCopy];
        item[(__bridge id)kSecValueData] = data;
        req->status = SecItemAdd((__bridge CFDictionaryRef)item, NULL);
        [data resetBytesInRange:NSMakeRange(0, data.length)];
        // Concurrent first saves may race. Always re-read the stored key and
        // never replace an existing key, including after a denied request.
        if (req->status == errSecSuccess || req->status == errSecDuplicateItem)
            req->status = readKey(attributes, req->bytes);
    }
}

static void finish(napi_env env, napi_status status, void *context) {
    Request *req = context;
    napi_value value;
    if (status == napi_ok && req->status == errSecSuccess &&
        napi_create_buffer_copy(env, sizeof(req->bytes), req->bytes, NULL, &value) == napi_ok) {
        napi_resolve_deferred(env, req->result, value);
    } else {
        napi_create_int32(env, req->status, &value);
        napi_reject_deferred(env, req->result, value);
    }
    memset_s(req->bytes, sizeof(req->bytes), 0, sizeof(req->bytes));
    napi_delete_async_work(env, req->work);
    free(req);
}

static napi_value load(napi_env env, napi_callback_info info) {
    napi_value args[2], name, promise;
    size_t count = 2, length = 0;
    Request *req = calloc(1, sizeof(Request));
    if (!req || napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 2 ||
        napi_get_value_string_utf8(env, args[0], NULL, 0, &length) != napi_ok ||
        (length != 7 && length != 36) ||
        napi_get_value_string_utf8(env, args[0], req->profile, sizeof(req->profile), NULL) != napi_ok ||
        strlen(req->profile) != length || napi_get_value_bool(env, args[1], &req->create) != napi_ok ||
        napi_create_string_utf8(env, "OOton Photos", NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_promise(env, &req->result, &promise) != napi_ok ||
        napi_create_async_work(env, NULL, name, fetch, finish, req, &req->work) != napi_ok ||
        napi_queue_async_work(env, req->work) != napi_ok) {
        if (req && req->work) napi_delete_async_work(env, req->work);
        free(req);
        napi_throw_error(env, NULL, "Unable to access the OOton photo key.");
        return NULL;
    }
    return promise;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "photoKey", NAPI_AUTO_LENGTH, load, NULL, &fn) != napi_ok) return NULL;
    return fn;
}
