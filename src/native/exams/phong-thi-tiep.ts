/** Sau đăng nhập, quay lại Phòng thi thử nếu được gửi sang từ đó (?tiep=/phong-thi-thu...). Chỉ nhận đường dẫn nội bộ của phòng thi. */
export function phongThiTiep(search:string){const t=new URLSearchParams(search).get('tiep')??'';return /^\/phong-thi-thu(?:[?#][^\s\\]*)?$/.test(t)&&!t.includes('//')?t:null;}
