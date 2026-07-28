# Web đẩy kết quả khảo sát — suckhoethudo.vn

Trang web (Vite + React) đọc file Excel kết quả khảo sát và gửi từng phiếu lên
hệ thống **suckhoethudo.vn**. Chạy **hoàn toàn trong trình duyệt**, gọi thẳng
API — không cần server backend (API đã bật CORS cho mọi origin).

Dùng chung cho nhiều form (đã kiểm thử form **20** ngoại trú và **21** tiêm chủng):
tự tải cấu trúc form qua API và khớp cột Excel với câu hỏi theo nội dung tiêu đề.

## Chạy thử ở máy

```bash
cd web
npm install
npm run dev        # mở http://localhost:5173
```

## Deploy lên Vercel

Cách nhanh nhất — trỏ Vercel vào thư mục `web`:

```bash
cd web
npx vercel          # lần đầu: đăng nhập & làm theo hướng dẫn
npx vercel --prod   # deploy bản chính thức
```

Hoặc trên vercel.com → **Add New Project** → import repo → đặt **Root Directory** = `web`.
Vercel tự nhận Vite (đã có sẵn `vercel.json`): build `npm run build`, output `dist`.

> Đây là trang tĩnh (static). Không cần biến môi trường, không cần function.

Web có **2 chế độ** (2 tab):

### A. Tạo tự động (ngẫu nhiên) — tab mặc định

Tạo phiếu khảo sát tự động từ **danh sách người dân**, dùng để đẩy kết quả random
hàng ngày.

1. **Chọn form** (20 ngoại trú / 21 tiêm chủng).
2. **Chọn cơ sở**: Trạm y tế phường Bồ Đề *hoặc* PKĐK Ngọc Lâm (cố định 2 cơ sở).
3. **Tải danh sách người dân** (file `hssk-danh-sach-nguoi-dan-*.xlsx`). Web tự
   nhận diện cột Họ tên, Ngày sinh, Giới tính, SĐT, BHYT.
4. **Nhập số lượng** phiếu → web chọn ngẫu nhiên bấy nhiêu người.
5. **Xem trước** rồi **Tạo & gửi**.

Với mỗi người, web điền: họ tên, tuổi (tính từ ngày sinh), giới tính, SĐT, BHYT,
cơ sở đã chọn; và sinh **điểm hài lòng ngẫu nhiên thiên tích cực**
(≈50% "Rất hài lòng", 35% "Hài lòng", 15% "Bình thường"); câu lựa chọn (quay lại/
giới thiệu…) chọn phương án tích cực.

### B. Đẩy từ file kết quả

Đẩy kết quả **có sẵn** từ file Excel export (khớp cột theo tiêu đề).

1. **Chọn form đích**.
2. **Chọn file Excel** kết quả.
3. **Kiểm tra ánh xạ** — xem số câu khớp và bảng cột ↔ câu hỏi.
4. **Xem trước** để soát cảnh báo, rồi **Gửi thật lên server**.

Cả hai chế độ đều có thanh tiến độ, log từng phiếu (thành công/lỗi), nút **Dừng**.

## Cấu trúc

| File | Vai trò |
|------|---------|
| `src/api.js` | Gọi API: tải form, tra cứu cơ sở y tế, gửi feedback |
| `src/excel.js` | Đọc Excel: `readExcel` (file kết quả, header 2 dòng), `readPeople` (danh sách người dân) |
| `src/mapping.js` | Khớp cột ↔ câu hỏi, chuyển đổi giá trị (điểm, ngày, select…) |
| `src/generator.js` | Sinh phiếu tự động từ danh sách người dân + 2 cơ sở cố định |
| `src/App.jsx` | Khung tab + tải form |
| `src/AutoMode.jsx` | Chế độ tạo tự động |
| `src/UploadMode.jsx` | Chế độ đẩy từ file kết quả |
| `src/shared.jsx` | Thành phần dùng chung (chọn form, log tiến độ, RNG) |

Logic được port từ công cụ dòng lệnh `../push_form.py` và cho kết quả ánh xạ
giống hệt.

## Lưu ý dữ liệu

- Trường trong form không có cột Excel tương ứng sẽ để trống.
- File tiêm chủng có cột "NƠI SINH SỐNG" là địa chỉ tự do trong khi form yêu cầu
  chọn *Thành thị/Nông thôn/Vùng sâu xa* → không khớp, để trống + cảnh báo.
- Mỗi phiếu gửi lên ẩn danh, `status: "pending"`.
