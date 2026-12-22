(() => {
  const release = window.OOTON_RELEASE || {version: '1.2.0', platforms: {}}
  const label = {mac: 'Mac', windows: 'Windows', android: 'Android'}
  const ext = {mac: '.dmg', windows: '.exe', android: '.apk'}
  const arch = {mac: 'Apple silicon', windows: 'x64', android: 'Android'}
  const instructions = {
    android: ['Check the SHA-256 checksum of the downloaded APK.', 'Open the APK in Files and choose Install.', 'If you enabled installation from this source, turn that permission off again.'],
    mac: ['Open the downloaded .dmg file.', 'Drag OOton onto Applications in the installer window.', 'Open Applications and launch OOton.'],
    windows: ['Find the downloaded .exe in Downloads.', 'Open the installer and follow its setup instructions.', 'Launch OOton and choose your profile.']
  }
  const id = key => document.getElementById(key)
  const link = id('download-link')
  const system = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent
  let os = /android/i.test(system+' '+navigator.userAgent) ? 'android' : /^win/i.test(system) ? 'windows' : 'mac'
  function setPlatform(platform) {
    os = platform
    const file = release.platforms[os]
    const available = Boolean(file && /^[a-f0-9]{64}$/.test(file.sha256))
    id('download-label').textContent = available ? 'Download OOton for '+label[os]+' ('+ext[os]+')' : label[os]+' download unavailable'
    link.setAttribute('aria-disabled', String(!available))
    if (available) {
      link.href = file.url
      link.download = file.filename
    } else {
      link.removeAttribute('href')
      link.removeAttribute('download')
    }
    id('release-info').textContent = 'Version '+(file?.version || release.version)+' · '+arch[os]+(available ? ' · '+Math.round(file.bytes/1048576)+' MiB' : '')
    id('hash-label').textContent = available ? file.filename+' · SHA-256' : 'No '+label[os]+' installer is included in this release.'
    id('checksum').textContent = available ? file.sha256 : ''
    const steps = available ? instructions[os] : ['Choose an available installer under Other platforms.']
    id('install-steps').replaceChildren(...steps.map(step => {
      const item = document.createElement('li')
      item.textContent = step
      return item
    }))
    id('platforms').open = false
  }
  document.querySelectorAll('[data-os]').forEach(button => button.addEventListener('click', () => {
    setPlatform(button.dataset.os)
    id('platforms').querySelector('summary').focus()
  }))
  link.addEventListener('click', event => {
    if (link.getAttribute('aria-disabled') === 'true') return event.preventDefault()
    id('install').open = true
    id('install').scrollIntoView({block:'nearest'})
  })
  document.querySelector('nav a[href="#install"]').addEventListener('click', () => { id('install').open = true })
  setPlatform(os)

  const preview = id('browser-preview')
  const opening = window.createOpeningPreview(preview, id('demo-caption'))
  const query = id('demo-query')
  const tabs = [
    {name:'Venice waterfront', pane:'left'},
    {name:'Kyoto garden', pane:'right'}
  ]
  const caption = {
    new:'The OOton start page, with your tabs tucked along the right edge.',
    split:'Two tabs share the window with a straight 50:50 split.',
    spotlight:'Type a place name, then choose a result to switch tabs.'
  }
  function showMode(mode) {
    opening.stop()
    preview.dataset.mode = mode
    id('demo-caption').textContent = caption[mode]
    id('demo-address').textContent = mode === 'new' ? 'ooton://newtab' : 'Venice waterfront'
    document.querySelectorAll('[data-demo]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.demo === mode)))
    const dialog = preview.querySelector('.spotlight')
    dialog.hidden = mode !== 'spotlight'
    if (!dialog.hidden) {
      query.value = ''
      filterTabs()
      query.focus()
    }
  }
  function filterTabs() {
    const found = tabs.filter(tab => tab.name.toLowerCase().includes(query.value.toLowerCase().trim()))
    const results = found.map(tab => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = tab.name
      button.addEventListener('click', () => {
        preview.dataset.mode = 'selected-'+tab.pane
        preview.querySelector('.spotlight').hidden = true
        id('demo-address').textContent = tab.name
        id('demo-caption').textContent = 'Switched to '+tab.name+'. Select Spotlight to try another search.'
        document.querySelector('[data-demo="spotlight"]').focus()
      })
      return button
    })
    if (!results.length) {
      const empty = document.createElement('p')
      empty.textContent = 'No matching tabs'
      results.push(empty)
    }
    id('demo-results').replaceChildren(...results)
  }
  id('replay-opening').addEventListener('click', () => {
    showMode('new')
    opening.play()
  })
  query.addEventListener('input', filterTabs)
  query.addEventListener('keydown', event => {
    if (event.key === 'Enter') id('demo-results').querySelector('button')?.click()
    if (event.key === 'Escape') { showMode('new'); document.querySelector('[data-demo="new"]').focus() }
  })
  document.querySelectorAll('[data-demo]').forEach(button => button.addEventListener('click', () => showMode(button.dataset.demo)))
})()
