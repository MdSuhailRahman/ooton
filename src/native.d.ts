export {};

declare global {
  interface UpdateStatus {
    current:string
    next?:string
    automatic:boolean
    phase:'idle'|'current'|'checking'|'available'|'installing'|'restarting'|'error'
    checked:number
    message:string
  }
  interface PersonalWallpaperState {
    active: string | null
    items: {id:string; preview:string}[]
    photo: string | null
    unavailable: boolean
    revision: number
  }
  interface OotonProfile {photo?:string;photoLocked?:boolean;id:string;name:string;icon:'initial'|'guest'|'work'|'study'|'star'|'globe'|'moon';accent:string;guest:boolean;hasCompletedOnboarding:boolean;importRequested?:boolean}
  type NativeCommand = 'tab-layout' | 'rail-strip' | 'pin-chrome' | 'rail-top' | 'rail-left' | 'rail-right' | 'rail-off' | `tab-number-${number}` | 'pip' | 'copy-clean' | 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'profiles' | 'new-tab' | 'reopen-tab' | 'close-tab' | 'address' | 'spotlight' | 'back' | 'forward' | 'reload' | 'ghost' | 'ghost-swipe' | 'settings' | 'escape' | 'split' | 'autofill' | 'visual-explain' | 'reader' | { type: 'open-url'|'preview-update'|'preview-closed'|'quick-peek'|'tab-media'; url?: string; guestId?:number; playing?:boolean; previewId?:number; title?:string; canBack?:boolean; canForward?:boolean };
  type TabMenuAction = 'reopen'|'group-new'|'group-existing'|'ungroup'|'new'|'duplicate'|'split'|'up'|'down'|'close'|'mute'
  type TabMenuState = { reopen:boolean; hasGroups:boolean; grouped:boolean; up:boolean; down:boolean; unsplit:boolean; muted?:boolean; canMute?:boolean }
  type NewsTopic = 'Tech & AI' | 'Sports' | 'Gaming' | 'World'
  interface NewsStory {
    id:string; url:string; title:string; published:number; source:string; publisher:string;
    topic:NewsTopic; tags:string[]; image:string; localImage?:string
  }
  interface NewsEdition {stories:NewsStory[]; checkedAt:number; online:boolean}
  interface NativeHistory {
    entries: Array<{ url: string; title: string }>;
    index: number;
  }
  interface BrowserDownload {
    id: string; filename: string; domain?:string; received: number; total: number; speed: number;
    state: 'progressing' | 'paused' | 'interrupted' | 'cancelled' | 'completed';
    done: boolean; canReveal: boolean; canOpen?: boolean; finishedAt: number;
  }
  interface DownloadSnapshot { revision: number; items: BrowserDownload[] }
  type ScreenKind = 'area'|'display'|'image';
  interface ScreenSnapshot { preview:string; width:number; height:number; observation:string }
  interface QwenTurn { role:'user'|'assistant'; content:string }
  interface QwenStatus { ready?:boolean; cancelled?:boolean; error?:string }
  interface VisualStatus { source?:'adapter'|'ollama'|'offline'; label?:string; error?:string; cancelled?:boolean; count?:number }
  interface ReaderArticle {title:string;byline:string;site:string;blocks:{kind:'paragraph'|'heading'|'image'|'quote'|'code'|'item'|'caption';text:string;url?:string}[]}
  type SitePermission = 'ask'|'blocked'|'allowed-once'|'system-blocked';
  interface SiteShieldSnapshot {origin:string;blocked:number;rejected?:number;editable:boolean;camera:SitePermission;microphone:SitePermission;location:'blocked'}
  interface Window {
    nativeBrowser?: {
      profile?: OotonProfile & {partition:string;secondary?:boolean}
      updates?: {
        run(action:'state'|'install'|'check'|'automatic',value?:boolean):Promise<UpdateStatus>
        subscribe(fn:(state:UpdateStatus)=>void):()=>void
      }
      wallpapers?: {
        run(action:'read'):Promise<PersonalWallpaperState>
        run(action:'add',value:{image:string;preview:string}[]):Promise<PersonalWallpaperState>
        run(action:'select'|'remove',value:string|null):Promise<PersonalWallpaperState>
        subscribe(fn:(state:PersonalWallpaperState)=>void):()=>void
      }
      profiles?: {run(action:'current'|'complete'|'edit',value?:unknown):Promise<OotonProfile>;run(action:'list'):Promise<OotonProfile[]>;run(action:'create'|'switch'|'window',value:unknown):Promise<void>;subscribe(fn:(p:OotonProfile)=>void):()=>void}
      chromeImport?: {
        run(action:'profiles'):Promise<string[]>
        run(action:'chooseProfile'):Promise<string|null>
        run(action:'csv'):Promise<string>
        run(action:'watch'|'unwatch',profile?:string):Promise<void>
        run(action:'read',profile:string,options:{bookmarks:boolean;history:boolean;mirror?:boolean}):Promise<{sites:import('./startSites').Site[];visits:import('./browsingHistory').Visit[]}>
        subscribe(fn:(profile:string)=>void):()=>void
      }
      previewControl(id:number,action:string,bounds?:{x:number;y:number;width:number;height:number}):void
      droppedHTML(file:File):string
      readonly isElectron: true;
      whenWindowShown():Promise<boolean>;
      screenQwen?: {
        visualStatus():Promise<VisualStatus>;
        visualExplain(guestId:number, token:string, url:string, question:string):Promise<VisualStatus>;
        clearVisual(token:string):Promise<unknown>;
        onVisualEnded?(listener:(token:string)=>void):()=>void;
        status():Promise<QwenStatus>;
        connect():Promise<QwenStatus>;
        capture(token:string,kind:ScreenKind):Promise<{image?:ScreenSnapshot;cancelled?:boolean;error?:string}>;
        ask(token:string,request:{question:string;observation:string;history:QwenTurn[]}):Promise<{answer?:string;error?:string}>;
        cancel(token:string):Promise<unknown>;
      };
      weather: import('../electron/forecast.mjs').ForecastService;
      readArticle?(id:number,url:string):Promise<ReaderArticle|null>;
      tabVisibility?(id:number,visible:boolean):void;
      activePageChanged():void;
      onCommand(listener: (command: NativeCommand) => void): () => void;
      siteShield?: {
        read(id:number,url:string):Promise<SiteShieldSnapshot|null>;
        block(id:number,url:string,type:'video'|'audio',value:boolean):Promise<boolean>;
      };
      favoriteIcon?(url:string,hint?:string):Promise<string|null>;
      pageAction?(id:number,action:string):Promise<number|boolean|null>;
      togglePip?(id:number):Promise<boolean>;
      setPrivacy(settings: { shield: boolean; doNotTrack: boolean; fingerprint:boolean; privateNetwork:boolean; rejectCookies:boolean }): Promise<void>;
      setTheme(theme: 'dark' | 'light' | 'system'): Promise<void>;
      suggest(query:string):Promise<string[]>;
      tabMenu(state:TabMenuState & {x:number;y:number}):Promise<TabMenuAction|null>;
      fullscreen():Promise<boolean>;
      onFullscreen(listener:(value:boolean)=>void):()=>void;
      askPage(request: { question: string; title: string; text: string }): Promise<{ answer: string; model: string } | null>;
      closeHistory(id:number):NativeHistory|null;
      saveHistory(id: number): Promise<NativeHistory | null>;
      restoreHistory(id: number, history: NativeHistory): Promise<boolean>;
      news: {
        cached():Promise<NewsEdition>; refresh():Promise<NewsEdition>; image(id:string):Promise<string|null>
      }
      downloads: {
        list(): Promise<DownloadSnapshot>;
        clear():Promise<void>; open(id:string):Promise<boolean>;
        subscribe(listener: (snapshot: DownloadSnapshot) => void): () => void;
        reveal(id: string): Promise<boolean>;
      };
      passwords: {
        status(): Promise<{open:boolean;method:string}>; unlock():Promise<void>; lock():Promise<void>; subscribe(fn:(open:boolean)=>void):()=>void; rename(id:string,username:string):Promise<SavedLogin>;
        list(): Promise<SavedLogin[]>;
        save(input: {id?:string; origin: string; username: string; password: string}): Promise<SavedLogin>;
        remove(id: string): Promise<void>;
        reveal(id: string): Promise<string>;
        copy(id: string): Promise<void>;
        matches(guestId:number,origin:string):Promise<{rows:SavedLogin[];method:string}|null>;
        onOffer(fn:(value:InlineOffer)=>void):()=>void;
        decide(id:number,token:string,action:'save'|'never'|'dismiss'):Promise<boolean>;
        fill(id: string, guestId: number, fieldToken?:number): Promise<'filled' | 'username-filled' | 'wrong-site' | 'no-form'>;
      };
    };
  }
  interface InlineOffer {guestId:number;token:string;origin?:string;username?:string;mode?:'save'|'update';expired?:boolean}
  interface SavedLogin { kind?:'passkey'; rp?:string; selectedAt?:number; id: string; origin: string; username: string }
}
