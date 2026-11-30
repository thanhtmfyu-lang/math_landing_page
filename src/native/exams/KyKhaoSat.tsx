import {useEffect,useRef,useState,type FormEvent} from 'react';
import R106PageIntro from '../../migration/R106PageIntro';
import {postLead} from '../../components/lead-client';
import {describeLeadSource,storedLeadSource} from '../../components/lead-source';
import {KS,KS_DOT_MA,KS_LOP,KS_THOI_GIAN,chuanZalo,ksRegistration,type KsDangKy} from './ky-khao-sat';
import './hsa-mock.css';
import './entrance-test.css';
import './ky-khao-sat.css';

const KEY='mtm:ky-khao-sat:v2';
/** SBD thật do phòng thi cấp (dạng KS26-11-0001). Bản cũ v1 lưu SBD băm ở máy (KS11-ABC123) không vào được phòng thi nên bỏ. */
const SBD_THAT=/^[A-Z][A-Z0-9]{1,7}-1[012]-[0-9]{4}$/;
type DaDangKy={sbd:string;hoTen:string;lop:string;maTraCuu?:string};
const doc=():DaDangKy|null=>{try{const v=JSON.parse(localStorage.getItem(KEY)??'null');return v&&SBD_THAT.test(v.sbd)?{sbd:v.sbd,hoTen:v.hoTen,lop:v.lop}:null;}catch{return null;}};
const coBanCu=()=>{try{return !!localStorage.getItem('mtm:ky-khao-sat:v1');}catch{return false;}};
const ghi=(v:DaDangKy)=>{try{localStorage.setItem(KEY,JSON.stringify({sbd:v.sbd,hoTen:v.hoTen,lop:v.lop}));localStorage.removeItem('mtm:ky-khao-sat:v1');}catch{/* bỏ qua */}};

/** Gọi phòng thi cấp SBD + mã tra cứu thật (action dang-ky-dot), cùng nơi /phong-thi-thu nhận vào thi. */
async function dangKyDot(f:KsDangKy):Promise<{sbd:string;maTraCuu:string}>{
 const r=await fetch('/api/phong-thi',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},credentials:'same-origin',
  body:JSON.stringify({action:'dang-ky-dot',dot:KS_DOT_MA,ten:f.hoTen.trim(),khoi:f.lop,truong:f.truong.trim(),sdt:chuanZalo(f.zaloPh)})});
 const d=await r.json().catch(()=>null);
 if(!r.ok||!d||typeof d.sbd!=='string'||typeof d.maTraCuu!=='string')throw new Error(d?.message??'Chưa đăng ký được. Em thử lại sau ít phút nhé.');
 return {sbd:d.sbd,maTraCuu:d.maTraCuu};
}

/** /ky-khao-sat: đăng ký Kỳ khảo sát MTM cuối kỳ I (05–06/12/2026), miễn phí, mở cho cả học sinh ngoài trung tâm. */
export default function KyKhaoSat(){
 const [f,setF]=useState<KsDangKy>({hoTen:'',lop:'',truong:'',sdtHs:'',zaloPh:'',dongY:false});
 const [xong,setXong]=useState<DaDangKy|null>(doc);
 const [banCu]=useState(()=>!doc()&&coBanCu());
 const [loi,setLoi]=useState('');const [dangGui,setDangGui]=useState(false);
 const ketQua=useRef<HTMLElement>(null);
 useEffect(()=>{if(xong?.maTraCuu&&ketQua.current){ketQua.current.scrollIntoView({block:'start',behavior:'smooth'});ketQua.current.focus({preventScroll:true});}},[xong]);
 const set=<K extends keyof KsDangKy>(k:K,v:KsDangKy[K])=>{setF(x=>({...x,[k]:v}));setLoi('');};
 const gui=async(e:FormEvent)=>{e.preventDefault();if(dangGui)return;setLoi('');
  try{
   ksRegistration(f,'',''); // kiểm phiếu trước, báo lỗi theo thứ tự ô
   setDangGui(true);
   const {sbd,maTraCuu}=await dangKyDot(f);
   // Kho lead vẫn nhận bản ghi (SĐT học sinh, nguồn kênh) để QL gọi nhắc; lỗi kho lead không làm hỏng đăng ký đã có SBD.
   void postLead('dang-ky',ksRegistration(f,sbd,describeLeadSource(storedLeadSource()))).catch(()=>undefined);
   const v={sbd,maTraCuu,hoTen:f.hoTen.trim(),lop:f.lop};ghi(v);setXong(v);
  }catch(err){setLoi(err instanceof Error?err.message:'Chưa gửi được đăng ký. Em thử lại nhé.');}
  finally{setDangGui(false);}
 };
 return <div className="hsa-page ep-root ks-page">
  <R106PageIntro className="hsa-intro" eyebrow="MINH THÀNH MATH · MIỄN PHÍ" title="Kỳ khảo sát Toán MTM cuối kỳ I" description={<><p>Kỳ thi riêng của Minh Thành Math cho học sinh lớp 10, 11, 12, trong và ngoài trung tâm. Đề MTM tự soạn đúng tiến độ học kỳ I (bộ Kết nối tri thức), mức trường chuyên và trọng điểm, cấu trúc như đề tốt nghiệp THPT.</p></>}>
   <ul className="hsa-facts"><li><strong>05–06/12</strong><span>Thứ Bảy, Chủ nhật</span></li><li><strong>{KS.phut}</strong><span>phút, nộp 1 lần</span></li><li><strong>0đ</strong><span>miễn phí</span></li></ul>
   <p className="hsa-actions ks-jump"><button type="button" className="hsa-primary" onClick={()=>document.getElementById('register')?.scrollIntoView({behavior:'smooth',block:'start'})}>{xong?'Xem số báo danh của em':'Đăng ký dự thi ngay'}</button></p>
  </R106PageIntro>
  <div className="ks-layout">
   <section className="hsa-card ks-info" aria-labelledby="ks-info-title">
    <h2 id="ks-info-title">Thể lệ</h2>
    <dl className="ks-rules">
     <div><dt>Thời gian</dt><dd>{KS_THOI_GIAN}. Em chọn lúc rảnh, làm liền {KS.phut} phút, nộp 1 lần.</dd></div>
     <div><dt>Hình thức</dt><dd>Làm trên minhthanhmath.vn bằng máy tính hoặc điện thoại, vào phòng thi bằng số báo danh.</dd></div>
     <div><dt>Đề</dt><dd>3 đề riêng cho lớp 10, 11, 12: 12 câu trắc nghiệm, 4 câu đúng sai, 6 câu trả lời ngắn, chấm tự động.</dd></div>
     <div><dt>Kết quả</dt><dd>Bảng xếp hạng theo khối công bố lúc {KS.xepHang}. Mỗi em nhận báo cáo 1 trang gửi Zalo phụ huynh: điểm, vị trí trong khối, 3 dạng mất điểm, việc cần làm trong 4 tuần.</dd></div>
     <div><dt>Vinh danh</dt><dd>Thủ khoa mỗi khối nhận bút khắc tên, sổ MTM và giấy chứng nhận; hạng 2–5 mỗi khối nhận sổ MTM và giấy chứng nhận.</dd></div>
    </dl>
   </section>
   {xong?<section id="register" ref={ketQua} tabIndex={-1} className="hsa-card ks-done" aria-live="polite">
    <p className="dv-kicker">Đăng ký thành công</p>
    <h2>{xong.hoTen} · lớp {xong.lop}</h2>
    <p className="ks-sbd"><span>Số báo danh</span><strong>{xong.sbd}</strong></p>
    {xong.maTraCuu&&<p className="ks-sbd"><span>Mã tra cứu (chỉ hiện một lần)</span><strong>{xong.maTraCuu}</strong></p>}
    <p>Em chụp màn hình lại số báo danh{xong.maTraCuu?' và mã tra cứu':''}. Từ {KS_THOI_GIAN.replace(/^Mở từ /,'')}, em vào <a href="/phong-thi-thu">minhthanhmath.vn/phong-thi-thu</a>, bấm "Vào thi bằng SBD". Máy này đã nhớ số báo danh; sang máy khác thì chọn "Đã có SBD" và nhập số báo danh cùng mã tra cứu.</p>
    <div className="hsa-actions"><a className="hsa-primary" href="/phong-thi-thu">Mở phòng thi</a><button type="button" className="hsa-ghost" onClick={()=>{setXong(null);setF({hoTen:'',lop:'',truong:'',sdtHs:'',zaloPh:'',dongY:false});}}>Đăng ký thêm một bạn</button></div>
   </section>:<form id="register" className="hsa-card ks-form" onSubmit={gui} noValidate aria-labelledby="ks-form-title">
    <h2 id="ks-form-title">Đăng ký dự thi</h2>
    {banCu&&<p className="hsa-error" role="status">Số báo danh em nhận trước đây (dạng KS11-ABC123) đã đổi. Em đăng ký lại để nhận số báo danh mới vào được phòng thi nhé.</p>}
    <label className="hsa-field"><span>Họ và tên học sinh *</span><input value={f.hoTen} onChange={e=>set('hoTen',e.target.value)} maxLength={60} autoComplete="name" required/></label>
    <fieldset className="hsa-field hsa-grades"><legend>Lớp *</legend><div>{KS_LOP.map(l=><label key={l} className={'hsa-grade'+(f.lop===l?' is-on':'')}><input type="radio" name="ks-lop" value={l} checked={f.lop===l} onChange={()=>set('lop',l)}/>Lớp {l}</label>)}</div></fieldset>
    <label className="hsa-field"><span>Trường đang học *</span><input value={f.truong} onChange={e=>set('truong',e.target.value)} maxLength={120} placeholder="Ví dụ: THPT Kim Liên" required/></label>
    <label className="hsa-field"><span>SĐT của em *</span><input value={f.sdtHs} onChange={e=>set('sdtHs',e.target.value)} inputMode="tel" maxLength={20} required/></label>
    <label className="hsa-field"><span>Số Zalo của phụ huynh *</span><input value={f.zaloPh} onChange={e=>set('zaloPh',e.target.value)} inputMode="tel" autoComplete="tel" maxLength={20} required aria-describedby="ks-zalo-help"/><small id="ks-zalo-help">Để nhận số báo danh, đường vào phòng thi và báo cáo 1 trang. MTM không gọi điện mời chào.</small></label>
    <label className="hsa-consent"><input type="checkbox" checked={f.dongY} onChange={e=>set('dongY',e.target.checked)} required/><span>Em và phụ huynh đồng ý: bảng xếp hạng hiện số báo danh, tên rút gọn và điểm (không hiện trường, số điện thoại); MTM chỉ dùng số Zalo để gửi thông tin kỳ khảo sát và kết quả.</span></label>
    {loi&&<p className="hsa-error" role="alert">{loi}</p>}
    <div className="hsa-actions"><button type="submit" className="hsa-primary" disabled={dangGui}>{dangGui?'Đang gửi…':'Đăng ký và nhận số báo danh'}</button></div>
   </form>}
  </div>
 </div>;
}
