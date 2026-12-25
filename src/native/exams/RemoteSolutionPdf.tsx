import React,{useState} from 'react';
/** Mở PDF lời giải của lượt đã nộp qua máy chủ (/api/exam solutionPdf). Liên kết ký chỉ sống ít phút nên mỗi lần bấm lấy liên kết mới.
 * Safari trên iPhone chặn cửa sổ mở sau khi chờ mạng: khi bị chặn thì hiện liên kết để em bấm mở. */
export default function RemoteSolutionPdf({open,label='Mở PDF đáp án và lời giải đầy đủ'}:{open:()=>Promise<string>;label?:string}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[url,setUrl]=useState('');
 return <div><button type="button" disabled={busy} onClick={()=>{setBusy(true);setMessage('');setUrl('');void open().then(u=>{const w=window.open(u,'_blank');if(w)w.opener=null;else setUrl(u);}).catch(e=>setMessage(e instanceof Error?e.message:'Chưa mở được PDF lời giải. Em thử lại sau.')).finally(()=>setBusy(false));}}>{busy?'Đang mở PDF…':label}</button>
  {url&&<p><a href={url} target="_blank" rel="noopener noreferrer">PDF lời giải đã sẵn sàng: bấm vào đây để mở</a></p>}<p role="status">{message}</p></div>;
}
