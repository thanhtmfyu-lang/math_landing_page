import type {AttendanceEvidenceSource} from './end-session-report';
import {attendanceOcrPath} from './attendance-ocr-path.mjs';

const maxBytes = 15 * 1024 * 1024;
const maxPages = 20;
const maxText = 120_000;

function abortIfNeeded(signal:AbortSignal){
 if(signal.aborted)throw new DOMException('Đã hủy đọc tệp.','AbortError');
}

async function openOcr(signal:AbortSignal){
 const {createWorker,OEM,PSM}=await import('tesseract.js');
 const langPath=new URL(attendanceOcrPath,window.location.origin).href;
 abortIfNeeded(signal);
 let fail:(error:Error)=>void=()=>{};
 const stopped=new Promise<never>((_,reject)=>{fail=reject;});
 void stopped.catch(()=>{});
 const cancel=()=>fail(new DOMException('Đã hủy đọc tệp.','AbortError'));
 signal.addEventListener('abort',cancel,{once:true});
 let closed=false;
 const timedOut=()=>fail(Error('Nhận diện chữ mất quá nhiều thời gian. Thử ảnh rõ hơn hoặc bảng CSV.'));
 let timer=window.setTimeout(timedOut,60_000);
 const loading=createWorker(['vie','eng'],OEM.LSTM_ONLY,{langPath,workerPath:`${langPath}/worker.min.js`,corePath:`${langPath}/core.wasm.js`,workerBlobURL:false,cacheMethod:'none',errorHandler:()=>{
  if(!closed)fail(Error('Chưa đọc được ảnh. Kiểm tra kết nối hoặc thử dùng ảnh rõ hơn.'));
 }});
 const close=async()=>{
  if(closed)return;
  closed=true;window.clearTimeout(timer);signal.removeEventListener('abort',cancel);
  void loading.then(worker=>worker.terminate()).catch(()=>{});
 };
 try{
  const worker=await Promise.race([loading,stopped]);
  window.clearTimeout(timer);
  return {close,read:async(image:File|HTMLCanvasElement,dense=false)=>{
   abortIfNeeded(signal);
   timer=window.setTimeout(timedOut,30_000);
   try{
    await Promise.race([worker.setParameters({tessedit_pageseg_mode:dense?PSM.SINGLE_BLOCK:PSM.SPARSE_TEXT}),stopped]);
    return (await Promise.race([worker.recognize(image),stopped])).data.text;
   }finally{window.clearTimeout(timer);}
  }};
 }catch(error){await close();throw error;}
}

async function pdfText(file:File,signal:AbortSignal){
 const [{getDocument,GlobalWorkerOptions},{default:workerUrl}]=await Promise.all([
  import('pdfjs-dist/legacy/build/pdf.mjs'),import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
 ]);
 GlobalWorkerOptions.workerSrc=workerUrl;
 const data=await file.arrayBuffer();
 abortIfNeeded(signal);
 const load=getDocument({data,isEvalSupported:false});
 let ocr:Awaited<ReturnType<typeof openOcr>>|undefined;
 try{
  const document=await load.promise;
  if(document.numPages>maxPages)throw Error(`Bảng giờ chấm công tối đa ${maxPages} trang. Chọn các trang thuộc ca cần đối chiếu.`);
  const pages:string[]=[];
  for(let number=1;number<=document.numPages;number++){
   abortIfNeeded(signal);
   const page=await document.getPage(number);
   try{
    const content=await page.getTextContent();
    const text=content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':' '):'').join('');
    const rows=text.split('\n').map(line=>line.trim()).filter(Boolean);
    if(rows.some(row=>/\d{1,2}:\d{2}/.test(row))){pages.push(rows.join('\n'));continue;}
    const viewport=page.getViewport({scale:1.7});
    const canvas=window.document.createElement('canvas');
    canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height);
    const canvasContext=canvas.getContext('2d');
    if(!canvasContext||canvas.width*canvas.height>12_000_000)throw Error('Trang PDF quá lớn để đọc trong trình duyệt.');
    const render=page.render({canvas,canvasContext,viewport});
    const cancel=()=>render.cancel();
    signal.addEventListener('abort',cancel,{once:true});
    try{await render.promise;ocr??=await openOcr(signal);pages.push(await ocr.read(canvas,true));}
    finally{signal.removeEventListener('abort',cancel);canvas.width=0;canvas.height=0;}
   }finally{page.cleanup();}
  }
  return pages.join('\n');
 }finally{await ocr?.close();await load.destroy();}
}

export async function readAttendanceEvidence(file:File,source:AttendanceEvidenceSource,signal:AbortSignal){
 abortIfNeeded(signal);
 if(file.size===0||file.size>maxBytes)throw Error('Chọn tệp có nội dung, dung lượng tối đa 15 MB.');
 const extension=file.name.split('.').pop()?.toLowerCase();
 let text:string;
 if(source==='zoom'){
  if(!extension||!['png','jpg','jpeg','webp'].includes(extension))throw Error('Ảnh Zoom cần có định dạng PNG, JPG hoặc WebP.');
  const ocr=await openOcr(signal);
  try{text=await ocr.read(file);}finally{await ocr.close();}
 }else if(extension==='pdf')text=await pdfText(file,signal);
 else{
  if(!extension||!['csv','tsv','txt'].includes(extension))throw Error('Bảng giờ chấm công cần có định dạng PDF, CSV hoặc TXT.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  const encoding=bytes[0]===0xFF&&bytes[1]===0xFE?'utf-16le':bytes[0]===0xFE&&bytes[1]===0xFF?'utf-16be':'utf-8';
  try{text=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch{throw Error('Lưu bảng dưới dạng CSV UTF-8 hoặc PDF rồi chọn lại.');}
 }
 abortIfNeeded(signal);
 if(!text.trim())throw Error('Chưa đọc được nội dung tệp. Thử ảnh rõ hơn hoặc dùng báo cáo xuất từ máy.');
 if(text.length>maxText)throw Error('Bảng có quá nhiều dòng. Chọn phần dữ liệu thuộc ca cần đối chiếu.');
 return text.trim();
}
