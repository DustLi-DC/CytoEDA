import snapshot from '../backend/data/offline.json' with { type: 'json' }
import metadata from '../package.json' with { type: 'json' }

export const release = snapshot
export const appVersion = metadata.version
export const presets = release.cases
export const rule = release.rule
export const bits = i => [i>>1,i%2]
export const inputKey = (example,i) => example.truth?bits(i).join(''):'--'
export const modeKey = noise => noise?'demo':'ref'
export function classify(value,expected){
  if(![0,1].includes(expected)||!Number.isFinite(value)||value<0||value>1)return 'INVALID'
  if(value>rule.low&&value<rule.high)return 'GRAY'
  return Number(value>=rule.high)===expected?'PASS':'REVERSED'
}
export const readout = (example,i,noise) => {
  if(!example.truth||!Number.isInteger(i)||i<0||i>3)throw RangeError('Invalid logic input')
  const expected=Number(example.truth[i])
  const value=example.frames[inputKey(example,i)][modeKey(noise)][100]
  const status=classify(value,expected)
  return {i,expected,value,status,ok:status==='PASS'}
}
export function traces(example,i,noise){
  const frames=example.frames[inputKey(example,i)]
  return [frames.ref, frames[modeKey(noise)]]
}
