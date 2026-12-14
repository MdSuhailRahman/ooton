// Perform a single atomic exchange. If the filesystem cannot do it, leave
// both bundles where they are. No elevated helper or copy-over fallback.
#import <AppKit/AppKit.h>
#include <node_api.h>
#include <stdio.h>
#include <sys/stat.h>
#include <limits.h>
#include <unistd.h>

static napi_value exchange(napi_env env, napi_callback_info info) {
    napi_value argv[2], result;
    size_t argc=2;
    char paths[2][PATH_MAX];
    if (napi_get_cb_info(env,info,&argc,argv,NULL,NULL)!=napi_ok || argc!=2) goto fail;
    for (int i=0;i<2;i++) {
        size_t len=0;
        struct stat st;
        if (napi_get_value_string_utf8(env,argv[i],NULL,0,&len)!=napi_ok || len>=PATH_MAX ||
            napi_get_value_string_utf8(env,argv[i],paths[i],PATH_MAX,NULL)!=napi_ok ||
            strlen(paths[i])!=len || paths[i][0]!='/' || lstat(paths[i],&st)!=0 ||
            !S_ISDIR(st.st_mode) || st.st_uid!=geteuid()) goto fail;
    }
    if (renamex_np(paths[0],paths[1],RENAME_SWAP)!=0) goto fail;
    napi_get_undefined(env,&result);
    return result;
fail:
    napi_throw_error(env,NULL,"The OOton application could not be exchanged.");
    return NULL;
}

static napi_value anotherProfile(napi_env env, napi_callback_info info) {
    bool found=false;
    @autoreleasepool {
        for (NSRunningApplication *app in [NSRunningApplication runningApplicationsWithBundleIdentifier:@"local.ooton.browser"]) {
            if (app.processIdentifier!=getpid() && !app.terminated) { found=true; break; }
        }
    }
    napi_value result;
    napi_get_boolean(env,found,&result);
    return result;
}
NAPI_MODULE_INIT() {
    napi_property_descriptor methods[]={
        {"exchange",NULL,exchange,NULL,NULL,NULL,napi_default,NULL},
        {"anotherProfile",NULL,anotherProfile,NULL,NULL,NULL,napi_default,NULL}
    };
    if(napi_define_properties(env,exports,2,methods)!=napi_ok) return NULL;
    return exports;
}
