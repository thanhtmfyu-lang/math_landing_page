import {normalizeRegistration,type Registration} from '../../components/registration-submit';
import {SDT_HS,chuanSdt} from '../../components/student-phone';
import dotRaw from '../../../server/phong-thi/dot.json';
/** Giờ mở/đóng lấy từ lịch đợt của Phòng thi (server/phong-thi/dot.json): một nguồn cho /ky-khao-sat và /phong-thi-thu. */
const KS_DOT=(dotRaw.dot as {ma:string;mo:string;dong:string;nguon?:string}[]).find(d=>d.ma==='ks-hk1-2026');
if(!KS_DOT)throw new Error('Thiếu đợt ks-hk1-2026 trong dot.json');
export const KS_DOT_MA=KS_DOT.ma;
/** Kỳ khảo sát MTM cuối kỳ I 2026–2027 (anh Thành duyệt mở cho học sinh ngoài 20/10/2026). Trang /ky-khao-sat chỉ nhận đăng ký;
 * ngày thi học sinh vào phòng thi /phong-thi-thu bằng số báo danh. Đăng ký đổ về kho lead (kind dang-ky, nguồn ky-khao-sat-ck1-2026). */
export const KS={ma:'ky-khao-sat-ck1-2026',ten:'Kỳ khảo sát MTM cuối kỳ I năm học 2026–2027',mo:KS_DOT.mo,dong:KS_DOT.dong,xepHang:'20:00 thứ Hai 07/12/2026',phut:90} as const;
const THU=['Chủ nhật','thứ Hai','thứ Ba','thứ Tư','thứ Năm','thứ Sáu','thứ Bảy'];
/** "07:00 thứ Bảy 05/12" theo giờ Việt Nam. */
export function gioVN(iso:string){const d=new Date(Date.parse(iso)+7*36e5);const p=(n:number)=>String(n).padStart(2,'0');
 return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${THU[d.getUTCDay()]} ${p(d.getUTCDate())}/${p(d.getUTCMonth()+1)}`;}
export const KS_THOI_GIAN=`Mở từ ${gioVN(KS.mo)} đến ${gioVN(KS.dong)}/${new Date(Date.parse(KS.dong)+7*36e5).getUTCFullYear()}`;
export const KS_LOP=['10','11','12'] as const;
export type KsLop=typeof KS_LOP[number];
export type KsDangKy={hoTen:string;lop:KsLop|'';truong:string;sdtHs:string;zaloPh:string;dongY:boolean};
const BASE32='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const chuanTen=(s:string)=>s.normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
/** Số báo danh cố định theo (SĐT phụ huynh, họ tên, lớp): đăng ký lại vẫn ra đúng số cũ, phòng thi tính lại được. Không phải mật khẩu. */
export async function soBaoDanh(zaloPh:string,hoTen:string,lop:KsLop){
 const raw=new TextEncoder().encode(['ks-ck1-2026',zaloPh,chuanTen(hoTen),lop].join('|'));
 const h=new Uint8Array(await crypto.subtle.digest('SHA-256',raw));
 let s='';for(let i=0;i<6;i++)s+=BASE32[h[i]%32];
 return `KS${lop}-${s}`;
}
/** Kiểm phiếu; trả bản ghi gửi kho lead hoặc ném lỗi tiếng Việt. */
export function ksRegistration(f:KsDangKy,sbd:string,leadSource:string):Registration{
 if(!f.hoTen.trim()||!f.lop||!f.truong.trim()||!f.sdtHs.trim()||!f.zaloPh.trim())throw new Error('Em điền đủ họ tên, lớp, trường, SĐT của em và Zalo phụ huynh nhé.');
 const sdtHs=chuanSdt(f.sdtHs);
 if(!sdtHs)throw new Error('SĐT của em là số di động 10 chữ số, bắt đầu bằng 0 hoặc +84.');
 if(f.hoTen.trim().length>60)throw new Error('Họ tên tối đa 60 ký tự.');
 if(f.truong.trim().length>120)throw new Error('Tên trường tối đa 120 ký tự.');
 if(!f.dongY)throw new Error('Em cần đồng ý điều khoản trước khi đăng ký.');
 return normalizeRegistration({studentName:f.hoTen,phone:f.zaloPh,grade:f.lop,message:'online',
  notes:[`${KS.ten} (05–06/12/2026)`,`Số báo danh: ${sbd}`,`Trường: ${f.truong.trim()}`,SDT_HS+sdtHs,'SĐT là Zalo phụ huynh để nhận báo cáo 1 trang'].join('\n'),
  leadSource:[KS.ma,leadSource].filter(Boolean).join(' · ')});
}
export const chuanZalo=(v:string)=>v.replace(/[\s().-]/g,'').replace(/^\+84/,'0');
