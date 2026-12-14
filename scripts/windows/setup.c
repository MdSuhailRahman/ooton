/* Per-user Windows x64 installer. The payload ZIP starts immediately after
 * this executable and ends with its little-endian 64-bit length. */
#include <stddef.h>
#include <stdint.h>
typedef void *handle;
typedef wchar_t wch;
typedef unsigned long u32;
typedef struct {u32 cb;wch *reserved,*desktop,*title;u32 x,y,w,h,cols,rows,fill,flags;unsigned short show,cb2;void *reserved2;handle in,out,err;} startup_info;
typedef struct {handle process,thread;u32 pid,tid;} process_info;
typedef struct {handle hwnd;unsigned int op;const wch *from,*to;unsigned short flags;int aborted;void *mapping;const wch *progress;} shell_file_op;
typedef struct {u32 a;unsigned short b,c;unsigned char tail[8];} guid;
#define API __declspec(dllimport)
API u32 GetModuleFileNameW(handle,wch*,u32);
API u32 GetSystemDirectoryW(wch*,u32);
API u32 GetTempFileNameW(const wch*,const wch*,unsigned int,wch*);
API int DeleteFileW(const wch*);
API int CreateDirectoryW(const wch*,void*);
API u32 GetFileAttributesW(const wch*);
API int MoveFileW(const wch*,const wch*);
API int CreateProcessW(const wch*,wch*,void*,void*,int,u32,void*,const wch*,startup_info*,process_info*);
API u32 WaitForSingleObject(handle,u32);
API int GetExitCodeProcess(handle,u32*);
API int CloseHandle(handle);
API void ExitProcess(unsigned int);
API int MessageBoxW(handle,const wch*,const wch*,unsigned int);
API long SHGetFolderPathW(handle,int,handle,u32,wch*);
API int SHFileOperationW(shell_file_op*);
API handle ShellExecuteW(handle,const wch*,const wch*,const wch*,const wch*,int);
API long CoInitialize(void*);
API void CoUninitialize(void);
API long CoCreateInstance(const guid*,void*,u32,const guid*,void**);
typedef struct FILE FILE;
API FILE *_wfopen(const wch*,const wch*);
API int _fseeki64(FILE*,int64_t,int);
API size_t fread(void*,size_t,size_t,FILE*);
API size_t fwrite(const void*,size_t,size_t,FILE*);
API int fclose(FILE*);
API int swprintf_s(wch*,size_t,const wch*,...);
API size_t wcslen(const wch*);
#define CAP 1024
#define FORMAT(dest,...) (swprintf_s(dest,sizeof(dest)/sizeof(*dest),__VA_ARGS__)>0)
static const wch title[]=L"OOton " VERSION L" Setup";
static wch self[CAP],root[CAP],parent[CAP],target[CAP],stage[CAP+1],zip[CAP],system_dir[CAP],tar[CAP],command[4*CAP],app[CAP];
static char buffer[65536];

static int make_dir(const wch *p){
    u32 a=GetFileAttributesW(p);
    return (a!=0xffffffff && (a&16)) || CreateDirectoryW(p,0);
}
static int save_payload(void){
    FILE *src=_wfopen(self,L"rb"), *dst=0;
    int64_t size=0;
    int ok=0;
    if(!src)return 0;
    if(_fseeki64(src,-8,2) || fread(&size,8,1,src)!=1 || size<=0 || size>2147483647 ||
       _fseeki64(src,-size-8,2) || !(dst=_wfopen(zip,L"wb")))goto done;
    while(size>0){
        size_t chunk=size>(int64_t)sizeof(buffer)?sizeof(buffer):(size_t)size;
        if(fread(buffer,1,chunk,src)!=chunk || fwrite(buffer,1,chunk,dst)!=chunk)goto done;
        size-=chunk;
    }
    ok=1;
done:
    if(dst && fclose(dst))ok=0;
    fclose(src);
    return ok;
}
static int unpack(void){
    startup_info info={0};process_info process={0};u32 result=1;
    info.cb=sizeof(info);
    if(!GetSystemDirectoryW(system_dir,CAP) || !FORMAT(tar,L"%ls\\tar.exe",system_dir) ||
       !FORMAT(command,L"\"%ls\" -xf \"%ls\" -C \"%ls\"",tar,zip,stage))return 0;
    if(!CreateProcessW(tar,command,0,0,0,0x08000000,0,stage,&info,&process))return 0;
    WaitForSingleObject(process.process,0xffffffff);
    GetExitCodeProcess(process.process,&result);
    CloseHandle(process.thread);CloseHandle(process.process);
    return result==0;
}
/* IShellLinkW and IPersistFile keep native Start menu integration independent
 * of Windows Script Host, PowerShell policy, and the computer's language. */
typedef struct {void **v;} object;
#define method(obj,slot,type) ((type)((obj)->v[(slot)]))
static int shortcut(void){
    const guid shell={0x00021401,0,0,{0xc0,0,0,0,0,0,0,0x46}};
    const guid shell_iid={0x000214f9,0,0,{0xc0,0,0,0,0,0,0,0x46}};
    const guid persist_iid={0x0000010b,0,0,{0xc0,0,0,0,0,0,0,0x46}};
    static wch menu[CAP],link[CAP],icon[CAP];
    object *s=0,*p=0;
    long hr=CoInitialize(0);if(hr<0)return 0;
    hr=SHGetFolderPathW(0,0x8002,0,0,menu);
    if(hr>=0 && FORMAT(link,L"%ls\\OOton.lnk",menu) && FORMAT(icon,L"%ls\\OOton.ico",target)){
        hr=CoCreateInstance(&shell,0,1,&shell_iid,(void**)&s);
        if(hr>=0)hr=method(s,20,long(*)(object*,const wch*))(s,app);
        if(hr>=0)hr=method(s,9,long(*)(object*,const wch*))(s,target);
        if(hr>=0)hr=method(s,17,long(*)(object*,const wch*,int))(s,icon,0);
        if(hr>=0)hr=method(s,0,long(*)(object*,const guid*,void**))(s,&persist_iid,(void**)&p);
        if(hr>=0)hr=method(p,6,long(*)(object*,const wch*,int))(p,link,1);
    }else hr=-1;
    if(p)method(p,2,u32(*)(object*))(p);
    if(s)method(s,2,u32(*)(object*))(s);
    CoUninitialize();
    return hr>=0;
}
static int install(void){
    static wch programs[CAP];
    if(MessageBoxW(0,L"Install OOton for this Windows user and add it to the Start menu?",title,0x24)!=6)return 0;
    if(!GetModuleFileNameW(0,self,CAP) || SHGetFolderPathW(0,0x801c,0,0,root)<0 ||
       !FORMAT(programs,L"%ls\\Programs",root) || !make_dir(programs) ||
       !FORMAT(parent,L"%ls\\OOton",programs) || !make_dir(parent) ||
       !FORMAT(target,L"%ls\\%ls",parent,BUILD_ID) || !FORMAT(app,L"%ls\\OOton.exe",target))return 1;
    if(GetFileAttributesW(app)==0xffffffff){
        if(!GetTempFileNameW(parent,L"oot",0,stage) || !DeleteFileW(stage) || !CreateDirectoryW(stage,0))return 1;
        int ok=FORMAT(zip,L"%ls\\payload.zip",stage) && save_payload() && unpack();
        DeleteFileW(zip);
        if(ok && MoveFileW(stage,target))stage[0]=0;
        if(stage[0]){
            shell_file_op op={0};op.op=3;op.from=stage;op.flags=0x614;SHFileOperationW(&op);
            if(GetFileAttributesW(app)==0xffffffff)return 1;
        }
    }
    if(!shortcut())MessageBoxW(0,L"OOton is installed, but Windows could not create its Start menu shortcut.",title,0x30);
    if(MessageBoxW(0,L"OOton is installed. Open it now?",title,0x24)==6 &&
       (intptr_t)ShellExecuteW(0,L"open",app,0,target,1)<=32)return 1;
    return 0;
}
void entry(void){
    int result=install();
    if(result)MessageBoxW(0,L"Setup could not finish. Check that the download is complete, your disk has free space, and Windows includes tar.exe.",title,0x10);
    ExitProcess(result);
}
