export function download(name,blob){
 const url=URL.createObjectURL(blob)
 const a=document.createElement('a')
 a.href=url;a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(url),10000)
}
// PNG stores physical density independently of the pixel dimensions.
export function printDensity(bytes){
 const chunk=new Uint8Array(21)
 const view=new DataView(chunk.buffer)
 view.setUint32(0,9)
 chunk.set([112,72,89,115],4)
 view.setUint32(8,11811)
 view.setUint32(12,11811)
 chunk[16]=1
 let crc=0xffffffff
 for(const byte of chunk.slice(4,17)){
   crc^=byte
   for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
 }
 view.setUint32(17,~crc)
 const parts=[bytes.slice(0,33),chunk]
 for(let i=33;i<bytes.length;){
   const end=i+12+new DataView(bytes.buffer,bytes.byteOffset+i,4).getUint32(0)
   if(String.fromCharCode(...bytes.slice(i+4,i+8))!=='pHYs')parts.push(bytes.subarray(i,end))
   i=end
 }
 return new Blob(parts,{type:'image/png'})
}
export async function png(blob,scale=3){
  const url=URL.createObjectURL(blob)
  try{
    const img=new Image()
    img.src=url
    await img.decode()
    const canvas=document.createElement('canvas')
    canvas.width=img.naturalWidth*scale;canvas.height=img.naturalHeight*scale
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
    const raster=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG'))))
    return printDensity(new Uint8Array(await raster.arrayBuffer()))
  }finally{URL.revokeObjectURL(url)}
}

