function bindKeyboard(contents, send, isMac=process.platform === 'darwin') {
  const commands = { t: 'new-tab', w: 'close-tab', l: 'address', k: 'spotlight', e: 'ghost', ',': 'settings', r: 'reload', '[': 'back', ']': 'forward' };
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isComposing) return;
    const key = input.key.toLowerCase();
    if (key === 'escape') { send('escape'); return; }
    const primary = isMac ? input.meta && !input.control : input.control && !input.meta;
    if(input.alt && !input.meta && !input.control && !input.shift){
      // On a Mac, Option changes the character, but the physical key is stable.
      const digit=/^Digit([1-9])$/.exec(input.code)?.[1] || (/^[1-9]$/.test(key)?key:null);
      const action=input.code==='KeyT'||key==='t'?'tab-layout':input.code==='Backslash'||key==='\\'?'pin-chrome':digit?'tab-number-'+digit:null;
      if(action){event.preventDefault();if(!input.isAutoRepeat)send(action);}
      return;
    }
    if (!primary || input.alt) return;
    const special = ({'+':'zoom-in','=':'zoom-in','-':'zoom-out','0':'zoom-reset'})[key] ||
      (input.shift ? ({c:'copy-clean',p:'pip'})[key] : null);
    const command = special || (input.shift ? (key === 'm' ? 'profiles' : key === 't' ? 'reopen-tab' : key === 'l' ? 'autofill' : key === 's' ? 'split' : key === 'r' ? 'reader' : key === 'e' && isMac ? 'visual-explain' : null) : commands[key]);
    if (command) {
      event.preventDefault();
      if (!input.isAutoRepeat) send(command);
    }
  });
}
module.exports={bindKeyboard};
