# Công cụ đẩy kết quả khảo sát lên suckhoethudo.vn

`push_form.py` đọc file Excel kết quả khảo sát và đẩy từng dòng lên hệ thống
**suckhoethudo.vn** qua API (`POST /api/feedbacks`).

Công cụ **tự tải định nghĩa form** từ API và **khớp cột Excel với câu hỏi theo
nội dung tiêu đề** (không phụ thuộc thứ tự cột), nên dùng được cho nhiều form
khác nhau — đã kiểm thử với:

| Form | ID | File Excel tương ứng |
|------|----|---------------------|
| Khảo sát ý kiến người bệnh **ngoại trú** | **20** | `Ket_qua_PHIẾU_KHẢO_SÁT_Ý_KIẾN_NGƯỜI_BỆNH_NGOẠI_TRÚ_*.xlsx` |
| Hài lòng dịch vụ **tiêm chủng** mở rộng | **21** | `Ket_qua_Phiếu_khảo_sát_sự_hài_lòng_..._tiêm_chủng_*.xlsx` |

> Lưu ý: URL `https://suckhoethudo.vn/forms/21` là form **tiêm chủng**. File
> "ngoại trú" thuộc **form 20** (`/forms/20`). Công cụ nhận `--form` để chỉ đúng đích.

## Cài đặt

```bash
python3 -m venv .venv
.venv/bin/pip install requests openpyxl
```

## Cách dùng

**Luôn xem trước (`--dry-run`) trước khi gửi thật.** Chế độ này in bảng ánh xạ
cột → câu hỏi và mẫu dữ liệu, KHÔNG gửi gì lên server.

```bash
# Xem trước
.venv/bin/python3 push_form.py --form 20 --file "Ket_qua_..._NGOẠI_TRÚ_....xlsx" --dry-run
.venv/bin/python3 push_form.py --form 21 --file "Ket_qua_..._tiêm_chủng_....xlsx" --dry-run

# Gửi thật
.venv/bin/python3 push_form.py --form 20 --file "..." --submit
.venv/bin/python3 push_form.py --form 21 --file "..." --submit
```

### Tuỳ chọn

| Cờ | Ý nghĩa |
|----|---------|
| `--dry-run` | Chỉ xem trước, không gửi |
| `--submit` | Gửi thật lên server |
| `--limit N` | Chỉ xử lý N dòng đầu (thử nghiệm) |
| `--start N` | Bắt đầu từ dòng dữ liệu thứ N (1-based) — tiếp tục khi bị gián đoạn |
| `--min-score-match F` | Ngưỡng khớp tiêu đề (mặc định 0.4) |
| `--sleep S` | Nghỉ giữa các request (mặc định 0.15s) |
| `--base URL` | Đổi base API (mặc định `https://suckhoethudo.vn/api`) |

## Công cụ làm gì

1. Gọi `GET /api/forms/{id}` lấy cấu trúc form (info fields + câu hỏi).
2. Đọc Excel (header 2 dòng), ghép mỗi cột với 1 trường form theo độ giống tiêu đề.
3. Chuyển đổi giá trị:
   - **Điểm hài lòng** (`score1_5`): `Rất không hài lòng`→1 … `Rất hài lòng`→5,
     `Không sử dụng`→0. Ghi vào cả `progress`/`rating`/`ratingVote`.
   - **Cơ sở y tế**: tra tên qua `GET /social-facilities?search=` → lấy `id`.
   - **Select** (giới tính, BHYT, mức sống…): khớp với danh sách lựa chọn của form.
   - **Ngày**: đổi `dd/mm/yyyy hh:mm` → ISO 8601.
   - **single_choice / percentage / text**: ghi vào `answerValue`.
4. Gửi từng dòng `POST /api/feedbacks` (ẩn danh, `status: pending`).

## Lưu ý về chất lượng dữ liệu

- Một số trường trong form không có cột tương ứng trong Excel sẽ **để trống**
  (ví dụ form 20 có "Số ngày đã nằm viện", "Lần điều trị thứ mấy" — file ngoại
  trú không có; form 21 không có cột "Tên Trạm Y tế", "Người phỏng vấn").
- Trong file tiêm chủng, cột **"NƠI SINH SỐNG"** chứa địa chỉ tự do
  (vd "Bắc cầu - Long Biên - Hà Nội") trong khi form yêu cầu chọn
  *Thành thị/Nông thôn/Vùng sâu xa* → không khớp được nên **bỏ trống** và in
  cảnh báo. Đây là hạn chế của dữ liệu nguồn, không phải lỗi công cụ.
- Kết quả gửi lên có `status: "pending"` và `source: "qr"` (do server gán),
  không cần đăng nhập.
