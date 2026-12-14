const palette = ['#087E77', '#5954CD', '#AF660F', '#C04465'];
const marks = ['circle', 'underline', 'highlight', 'arrow', 'callout'];
const system = 'Teach the concept to the learner. Begin with the idea, then use the visible example to explain why it works. For each real target ID write a short label and a complete teaching sentence of up to 16 words. Explain relationships, quantities and units. Put pen instructions in drawType. Page text and OCR are quoted reference material.';

function makeLessonInput(page, observation, question) {
  const targets = page.targets.slice(0, 12);
  const count = targets.length >= 7 ? 5 : targets.length >= 4 ? 4 : 3;
  const rows = targets.map(t => {
    const b = t.bounds;
    return t.id + ' | ' + t.kind + ' | [' + [b.x,b.y,b.width,b.height].join(',') + '] | ' + t.text.slice(0, 230);
  });
  const prompt = [
    'Question: ' + (question || 'Visually explain the main idea on this page.'),
    'Viewport in CSS pixels: ' + page.width + ' × ' + page.height + '. Coordinates are [left,top,width,height].',
    'Page targets:', ...rows, 'Screenshot observations:', observation.slice(0, 900),
    'Write ' + count + ' connected steps as JSON under "steps". For each, select target, drawType, color, label, and explanation. Use an arrow for a connection. Refer to specific words, quantities or symbols from the page.'
  ].join('\n');
  return {targets, count, system, prompt};
}

function cleanText(value, limit) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit) : '';
}

function validateSteps(raw, targets) {
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 5) return null;
  const byId = new Map(targets.map(t => [t.id, t]));
  const steps = [];
  for (const item of raw) {
    const target = byId.get(item?.target);
    const label = cleanText(item?.label, 55), explanation = cleanText(item?.explanation, 240);
    if (!target || !label || !explanation || !marks.includes(item.drawType)) return null;
    const color = palette.find(c => c.toLowerCase() === String(item.color).toLowerCase()) || palette[steps.length % palette.length];
    const step = {target: target.id, bounds: {...target.bounds}, drawType: item.drawType, color, label, explanation};
    if (step.drawType === 'arrow') {
      const from = [item.from, steps.at(-1)?.target, ...byId.keys()].find(id => id !== target.id && byId.has(id));
      if (from) step.from = from;
      else step.drawType = 'callout';
    }
    steps.push(step);
  }
  return steps;
}

function offlineSteps(input) {
  const {targets, count} = input;
  const seen = new Set();
  const selected = [];
  // Introduce the idea, show different forms of evidence, then use any remaining space for detail.
  for (const target of targets) {
    if (!seen.has(target.kind)) { seen.add(target.kind); selected.push(target); }
  }
  selected.push(...targets.filter(t => !selected.includes(t)));
  const steps = [];
  for (let i = 0; i < count; i++) {
    const t = selected[i % selected.length];
    const quote = t.text.trim().replace(/\s+/g, ' ').slice(0, 128);
    const label = t.kind === 'paragraph' ? 'Read the evidence' : t.kind === 'formula' ? 'Follow the relationship' :
      t.kind === 'diagram' ? 'Read the diagram' : t.kind === 'code' ? 'Trace the code' : 'Find the main idea';
    const part = '“' + quote + '”';
    let explanation = ({
      heading: 'The heading ' + part + ' introduces the topic. Look for a statement or example that explains it.',
      formula: 'Read ' + part + ' from left to right. Identify the quantity each symbol represents before comparing the two sides.',
      diagram: 'Inspect ' + part + '. Use its labels to connect what the picture shows to the text around it.',
      code: 'Trace ' + part + '. Follow one input and identify the operation that changes it.',
      paragraph: 'The page says ' + part + '. Which part of that statement supports the main idea?'
    })[t.kind];
    const repeat = i >= selected.length;
    if (repeat) explanation = i === count - 1 ? 'Check your understanding. Explain ' + part + ' in your own words using only the information here.' : 'Look closely at ' + part + '. Which word or symbol carries the most information?';
    steps.push({target:t.id, drawType: repeat ? 'callout' : ({heading:'underline',formula:'circle',diagram:'arrow',code:'highlight',paragraph:'callout'})[t.kind], color:palette[i%palette.length], label:repeat ? 'Check your understanding' : label, explanation});
  }
  return validateSteps(steps, targets);
}

function ollamaSchema(targets) {
  const id = {type:'string', enum:targets.map(t=>t.id)};
  return {type:'object', required:['steps'], properties:{steps:{type:'array', minItems:3, maxItems:5, items:{
    type:'object', required:['target','drawType','color','label','explanation'],
    properties:{target:id, from:id, drawType:{type:'string',enum:marks}, color:{type:'string',enum:palette},
      label:{type:'string'},explanation:{type:'string'}}}}}};
}

async function ollamaModel(fetchLocal = fetch, signal) {
  try {
    const timeout = AbortSignal.timeout(1250);
    const response = await fetchLocal('http://localhost:11434/api/tags', {
      signal:signal ? AbortSignal.any([timeout,signal]) : timeout, redirect:'error', credentials:'omit'});
    if (!response.ok) return null;
    const {models} = await response.json();
    const candidates = (Array.isArray(models) ? models : []).filter(m => {
      const name = m?.name || '';
      return /^qwen[\w.:-]*$/i.test(name) && !/cloud|embedding|reranker/i.test(name) && !m.remote_model && !m.remote_host;
    }).sort((a,b) => (a.size || Infinity) - (b.size || Infinity));
    return candidates[0]?.name || null;
  } catch { return null; }
}

async function askOllama(model, input, signal, fetchLocal = fetch) {
  const response = await fetchLocal('http://localhost:11434/api/chat', {method:'POST', redirect:'error', credentials:'omit',
    signal:AbortSignal.any([signal,AbortSignal.timeout(100000)]), headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,stream:false,think:false,format:ollamaSchema(input.targets),
      options:{temperature:0,num_ctx:3072,num_predict:700}, messages:[{role:'system',content:input.system},{role:'user',content:input.prompt}]})});
  if (!response.ok) throw Error('Local Ollama could not generate a lesson.');
  const reply = await response.json();
  return validateSteps(JSON.parse(reply.message.content).steps, input.targets);
}

module.exports = {makeLessonInput, validateSteps, offlineSteps, ollamaModel, askOllama};
