function normalize(text:string) {return text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()}
function score(text:string, query:string) {
  const index=text.indexOf(query)
  if(index>=0)return 120-(index===0?0:12)-Math.min(index,65)*.3
  let cursor=0,first=-1,last=-1
  for(const letter of query){
    const next=text.indexOf(letter,cursor)
    if(next<0)return -1
    if(first<0)first=next
    last=next;cursor=next+1
  }
  return 65-Math.min(55,last-first-query.length+1+first*.2)
}

export type Choice={group:'tabs'|'bookmarks'|'history'|'pages'|'actions';label:string;url:string;id?:string}

export function searchChoices<T extends Choice>(raw:string,choices:T[]):T[]{
  const prefix=/^@(tabs|history|bookmarks)(?:\s+|$)/i.exec(raw.trimStart());const scope=prefix?.[1].toLowerCase();
  const query=normalize((prefix?raw.trimStart().slice(prefix[0].length):raw).trim());
  return choices.filter(c=>!scope||c.group===scope).map(row=>({row,rank:query?Math.max(score(normalize(row.label),query),score(normalize(row.url),query)-7):0})).filter(x=>x.rank>=0).sort((a,b)=>b.rank-a.rank).slice(0,28).map(x=>x.row);
}

// A bounded arithmetic grammar. Page and palette input never become executable code.
export function calculate(input:string):number|undefined {
  const expr=input.trim().replace(/^=\s*/,'').replace(/×/g,'*').replace(/÷/g,'/').replace(/−/g,'-').replace(/\*\*/g,'^')
  if(!expr||expr.length>160||!/[+*/^%()-]/.test(expr))return undefined
  const tokens=expr.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[()+*/^%-]|\S/gi)||[]
  let at=0
  function atom():number {
    const value=tokens[at++]
    let n:number
    if(value==='('){n=sum();if(tokens[at++]!==')')throw Error()}
    else {if(!value||!/^\d|^\.\d/.test(value))throw Error();n=Number(value)}
    while(tokens[at]==='%'&&!/^(?:\d|\.\d|\()/.test(tokens[at+1]||'')){at++;n/=100}
    return n
  }
  function power():number {const n=atom();if(tokens[at]!=='^')return n;at++;return n**signed()}
  function signed():number {if(tokens[at]==='+'||tokens[at]==='-'){const sign=tokens[at++];return (sign==='-'?-1:1)*signed()}return power()}
  function product():number {let n=signed();while(['*','/','%'].includes(tokens[at])){const op=tokens[at++],v=signed();n=op==='*'?n*v:op==='/'?n/v:n%v}return n}
  function sum():number {let n=product();while(tokens[at]==='+'||tokens[at]==='-'){const op=tokens[at++],v=product();n=op==='+'?n+v:n-v}return n}
  try {const result=sum();return at===tokens.length&&Number.isFinite(result)?Number(result.toPrecision(14)):undefined}catch{return undefined}
}

export function currencyRequest(input:string) {
  const m=/^\s*(?:(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)\s*)?([a-z]{3})\s+(?:to|in|→)\s+([a-z]{3})\s*$/i.exec(input)
  if(!m)return undefined
  const amount=Number((m[1]||'1').replace(/,/g,''));return Number.isFinite(amount)?{amount,from:m[2].toUpperCase(),to:m[3].toUpperCase()}:null
}


// Calendar-day bounds follow the profile computer's local time, including DST changes.
export function historyRange(group:string,now=Date.now()):[number,number] {
  function midnight(offset:number){
    const d=new Date(now)
    d.setHours(0,0,0,0)
    d.setDate(d.getDate()+offset)
    return d.getTime()
  }
  if(group==='Today')return [midnight(0),midnight(1)]
  if(group==='Yesterday')return [midnight(-1),midnight(0)]
  if(group==='Last 7 Days')return [midnight(-6),midnight(1)]
  if(group==='Last Week'){
    const mondayOffset=-((new Date(now).getDay()+6)%7)
    return [midnight(mondayOffset-7),midnight(mondayOffset)]
  }
  return [-Infinity,Infinity]
}
export function parseHistoryQuery(raw:string,now=Date.now()){
  const match=/(?:^|\s)(today|yesterday|last 7 days|last week)(?=\s|$)/i.exec(raw)
  const scope=/(?:^|\s)site:([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?=\s|$)/i.exec(raw)
  if(!match&&!scope)return null
  const groups:Record<string,string>={today:'Today',yesterday:'Yesterday','last 7 days':'Last 7 Days','last week':'Last Week'}
  const [from,until]=historyRange(match?groups[match[1].toLowerCase()]:'All History',now)
  let text=raw
  if(match)text=text.replace(match[0],' ')
  if(scope)text=text.replace(scope[0].trim(),' ')
  return {text:text.trim().replace(/\s+/g,' '),from,until,site:scope?.[1].toLowerCase()}
}
export function matchesHistorySite(url:string,site?:string){
  if(!site)return true
  try{const host=new URL(url).hostname.replace(/\.$/,'');return host===site || host.endsWith('.'+site)}catch{return false}
}
