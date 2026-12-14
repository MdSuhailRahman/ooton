const test=require('node:test'),assert=require('node:assert/strict');
const {isTabURL}=require('../electron/tab-url.cjs');
test('remote attachment routes stay separate from locally opened HTML',()=>{
  for(const url of ['https://mail-attachment.googleusercontent.com/a.html','blob:https://mail.google.com/id','blob:null/id','about:blank','data:text/html;charset=utf-8,%3Cp%3Ehello'])assert.ok(isTabURL(url),url);
  const local='file:///tmp/test%20file.html';
  assert.equal(isTabURL(local),false);assert.ok(isTabURL(local,true));
  for(const url of ['javascript:void(0)','data:application/javascript,alert(1)','file:///etc/passwd','file://remote/share/test.html','https://name:secret@example.test/path'])assert.equal(isTabURL(url,true),false,url);
});
