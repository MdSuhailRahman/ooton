export const privacyOptions = [
  {key:'fingerprint', label:'Fingerprint protection', detail:'Reduce identifying details in canvas, audio and graphics readouts. Applies on the next page load.'},
  {key:'privateNetwork', label:'Private connections', detail:'Restrict direct WebRTC traffic. Website tabs require encrypted connections outside localhost.'},
  {key:'rejectCookies', label:'Reject optional cookies', detail:'Choose Reject on supported consent banners.'}
] as const
export type PackKey = typeof privacyOptions[number]['key']


export function activitySummary(blocked:number,rejected:number,shield:boolean){
  const actions=[]
  if(blocked)actions.push('blocked '+blocked+' ad or tracker request'+(blocked===1?'':'s'))
  if(rejected)actions.push('rejected '+rejected+' cookie banner'+(rejected===1?'':'s'))
  const activity=actions.length?'OOton '+actions.join(' and ')+' on this visit.':'No blocks or cookie rejections recorded on this visit.'
  return shield?activity:activity+' Ad and tracker blocking is currently off.'
}
