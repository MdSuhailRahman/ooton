package com.mdsuhailrahman.ooton;

import android.net.Uri;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.FrameLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONTokener;

// Only the local, packaged UI runs in Capacitor. A page never gets a JS bridge.
@CapacitorPlugin(name="PhonePages")
public final class PhonePages extends Plugin {
    private final Map<String,WebView> views = new HashMap<>();

    private static boolean allowed(Uri uri) {
        return uri != null && "https".equalsIgnoreCase(uri.getScheme()) &&
            uri.getHost()!=null && uri.getUserInfo()==null;
    }
    private void event(String id, String action, WebView view, boolean down) {
        if (views.get(id)!=view) return;
        JSObject data=new JSObject();
        data.put("id",id);
        data.put("action",action);
        data.put("down",down);
        if ("page".equals(action)) {
            String url=view.getUrl();
            if (url==null || !allowed(Uri.parse(url))) return;
            data.put("url",url);
            data.put("title",view.getTitle());
            data.put("canBack",view.canGoBack());
            data.put("canForward",view.canGoForward());
        }
        notifyListeners("change",data);
    }
    private WebView create(String id, String profile, String url, FrameLayout host) {
        boolean profiles=WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        if (!profiles && !"Default".equals(profile))
            throw new IllegalStateException("Update Android System WebView to use multiple profiles");
        WebView view=new WebView(getActivity());
        if (profiles) WebViewCompat.setProfile(view,"ooton_"+profile);
        WebSettings settings=view.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !allowed(r.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, String target) {
                return !allowed(Uri.parse(target));
            }
            @Override public void onPageFinished(WebView v, String target) {
                event(id,"page",v,false);
            }
            @Override public void doUpdateVisitedHistory(WebView v,String url,boolean reload) {
                event(id,"page",v,false);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) event(id,"error",v,false);
            }
        });
        view.setOnTouchListener((v,e)->{
            if(e.getActionMasked()==MotionEvent.ACTION_DOWN) event(id,"focus",view,false);
            return false;
        });
        view.setOnScrollChangeListener(new View.OnScrollChangeListener(){
            private int anchor=0;
            @Override public void onScrollChange(View v,int x,int y,int oldX,int oldY) {
                if (Math.abs(y-anchor)>18 || y==0) {
                    event(id,"scroll",view,y>anchor && y>0);
                    anchor=y;
                }
            }
        });
        views.put(id,view);
        view.setVisibility(View.INVISIBLE);
        host.addView(view);
        view.loadUrl(url);
        return view;
    }

    @PluginMethod public void place(PluginCall call) {
        String id=call.getString("id",""), url=call.getString("url","");
        String profile=call.getString("profile","Default");
        if (id.isEmpty() || !allowed(Uri.parse(url)) || !profile.matches("Default|[a-f0-9-]{36}")) {
            call.reject("Use HTTPS and a valid profile");return;
        }
        getActivity().runOnUiThread(()->{
            try {
                FrameLayout host=getActivity().findViewById(android.R.id.content);
                WebView view=views.get(id);
                if (!call.getBoolean("visible",false)) {
                    if (view!=null) {view.setVisibility(View.INVISIBLE);view.onPause();}
                    call.resolve();return;
                }
                if (view==null) view=create(id,profile,url,host);
                View shell=getBridge().getWebView();
                int[] pos=new int[2],base=new int[2];
                shell.getLocationInWindow(pos);host.getLocationInWindow(base);
                int l=coord(call,"left",shell.getWidth()), t=coord(call,"top",shell.getHeight());
                int r=coord(call,"right",shell.getWidth()), b=coord(call,"bottom",shell.getHeight());
                FrameLayout.LayoutParams params=new FrameLayout.LayoutParams(Math.max(1,r-l),Math.max(1,b-t));
                params.leftMargin=l+pos[0]-base[0];params.topMargin=t+pos[1]-base[1];
                view.setLayoutParams(params);
                view.setVisibility(View.VISIBLE);view.onResume();call.resolve();
            } catch (Exception e) {call.reject("Cannot display this page",e);}
        });
    }
    private int coord(PluginCall call,String key,int size) {
        return (int)Math.round(size*Math.min(1,Math.max(0,call.getDouble(key,0.0))));
    }
    private void remove(WebView view) {
        ((ViewGroup)view.getParent()).removeView(view);
        view.stopLoading();view.destroy();
    }
    @PluginMethod public void control(PluginCall call) {
        getActivity().runOnUiThread(()->{
            String id=call.getString("id","");
            WebView view=views.get(id);
            if (view!=null) switch (call.getString("action","")) {
                case "back": if(view.canGoBack()) view.goBack();break;
                case "forward": if(view.canGoForward()) view.goForward();break;
                case "reload": view.reload();break;
                case "close": views.remove(id);remove(view);break;
            }
            call.resolve();
        });
    }
    @PluginMethod public void passage(PluginCall call) {
        getActivity().runOnUiThread(()->{
            WebView view=views.get(call.getString("id",""));
            if (view==null || view.getUrl()==null || !allowed(Uri.parse(view.getUrl()))) {
                call.reject("No page");return;
            }
            view.evaluateJavascript("(document.body?.innerText || '').slice(0,1600)",value->{
                try {
                    Object text=new JSONTokener(value).nextValue();
                    JSObject result=new JSObject();
                    result.put("text",text instanceof String?text:"");
                    call.resolve(result);
                } catch (Exception e) {call.reject("Page text unavailable");}
            });
        });
    }
    @Override protected void handleOnDestroy() {
        for(WebView view:views.values()) remove(view);
        views.clear();
    }
}
