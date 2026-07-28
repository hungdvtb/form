#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Công cụ đẩy kết quả khảo sát từ file Excel lên hệ thống suckhoethudo.vn.

Hoạt động với BẤT KỲ form nào trên hệ thống (form 20 - ngoại trú, form 21 - tiêm
chủng, ...): công cụ tự tải định nghĩa form qua API rồi khớp các cột trong Excel
với các câu hỏi / trường thông tin của form dựa trên NỘI DUNG TIÊU ĐỀ (không phụ
thuộc vào thứ tự cột), nên các file export có bố cục khác nhau vẫn chạy được.

Cách dùng:
    # Xem trước (KHÔNG gửi lên server) - luôn chạy cái này trước
    python3 push_form.py --form 20 --file "Ket_qua_...NGOAI_TRU....xlsx" --dry-run
    python3 push_form.py --form 21 --file "Ket_qua_...TIEM_CHUNG....xlsx" --dry-run

    # Gửi thật
    python3 push_form.py --form 20 --file "..." --submit
    python3 push_form.py --form 21 --file "..." --submit

Tuỳ chọn:
    --limit N        chỉ xử lý N dòng đầu (để thử)
    --start N        bỏ qua N dòng dữ liệu đầu tiên (bắt đầu từ dòng N, 1-based)
    --base URL       đổi base URL (mặc định https://suckhoethudo.vn/api)
    --min-score-match F   ngưỡng khớp tiêu đề tối thiểu (mặc định 0.4)
"""

import argparse
import re
import sys
import time
import unicodedata

try:
    import requests
    import openpyxl
except ImportError:
    print("Thiếu thư viện. Cài bằng: pip install requests openpyxl", file=sys.stderr)
    raise

DEFAULT_BASE = "https://suckhoethudo.vn/api"

# Nhãn score1_5 -> điểm (theo đúng bundle của web: HvA)
SCORE_MAP = {
    "rat khong hai long": 1,
    "khong hai long": 2,
    "binh thuong": 3,
    "hai long": 4,
    "rat hai long": 5,
    "khong su dung": 0,
    # nhãn thay thế (text2 trong bundle)
    "rat kem": 1, "kem": 2, "trung binh": 3, "tot": 4, "rat tot": 5,
}


# ----------------------------------------------------------------------------
# Chuẩn hoá & so khớp văn bản tiếng Việt
# ----------------------------------------------------------------------------
def strip_accents(s):
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return s.replace("đ", "d").replace("Đ", "D")


def norm(s):
    """Chuẩn hoá để so khớp: bỏ dấu, thường hoá, bỏ tiền tố kiểu 'A1.', 'a.', '1)'."""
    s = strip_accents(str(s or "")).lower().strip()
    # bỏ tiền tố đánh số câu: "a1.", "b8.", "e4.", "1.", "3.", "a)"
    s = re.sub(r"^\s*[a-e]?\d*\s*[.)-]\s*", "", s)
    s = re.sub(r"[^\w\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def tokens(s):
    return set(norm(s).split())


def jaccard(a, b):
    ta, tb = tokens(a), tokens(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def best_match(target, candidates, key=lambda x: x):
    """Trả về (index, score) của candidate khớp nhất với target."""
    best_i, best_s = -1, 0.0
    for i, c in enumerate(candidates):
        s = jaccard(target, key(c))
        if s > best_s:
            best_i, best_s = i, s
    return best_i, best_s


def score_from_label(label):
    n = norm(label)
    if n in SCORE_MAP:
        return SCORE_MAP[n]
    # khớp mềm nếu có ký tự thừa
    for k, v in SCORE_MAP.items():
        if n == k or (k in n and len(n) - len(k) <= 6):
            return v
    return None


# ----------------------------------------------------------------------------
# API client
# ----------------------------------------------------------------------------
class Api:
    def __init__(self, base):
        self.base = base.rstrip("/")
        self.s = requests.Session()
        self.s.headers.update({"Content-Type": "application/json"})
        self._fac_cache = {}

    def get_form(self, form_id):
        r = self.s.get(f"{self.base}/forms/{form_id}", timeout=30)
        r.raise_for_status()
        return r.json()["data"]

    # Bảng ánh xạ tên cơ sở trong Excel -> id trên hệ thống, cho các trường hợp
    # tên không tra cứu được tự động (khác cách gọi). Khoá đã chuẩn hoá bằng norm().
    FACILITY_ALIASES = {
        # "PKĐK Bồ Đề" (tên trong Excel) là Trạm y tế phường Bồ Đề trên hệ thống
        norm("PKĐK Bồ Đề"): {"key": "tyt-bo-de", "value": "Trạm y tế phường Bồ Đề"},
    }

    def resolve_facility(self, name):
        """Tìm cơ sở y tế theo tên -> trả về {'key': id, 'value': name} hoặc None.

        Ưu tiên bảng alias thủ công; nếu không có thì tra API và CHỈ chấp nhận
        khi độ giống đủ cao. Nếu không chắc chắn -> trả None và cảnh báo rõ ràng
        (KHÔNG tự đoán để tránh gán sai cơ sở)."""
        if not name:
            return None
        key = norm(name)
        if key in self.FACILITY_ALIASES:
            return self.FACILITY_ALIASES[key]
        if key in self._fac_cache:
            return self._fac_cache[key]
        try:
            r = self.s.get(f"{self.base}/social-facilities",
                           params={"search": name, "limit": 20}, timeout=30)
            r.raise_for_status()
            items = r.json().get("data") or []
        except Exception as e:
            print(f"    [!] Lỗi tìm cơ sở '{name}': {e}", file=sys.stderr)
            items = []
        result = None
        if not items:
            print(f"    [!] KHÔNG tìm thấy cơ sở '{name}' trên hệ thống -> để TRỐNG. "
                  f"Hãy thêm vào FACILITY_ALIASES.", file=sys.stderr)
        else:
            i, sc = best_match(name, items, key=lambda x: x.get("name", ""))
            if i >= 0 and sc >= 0.7:
                result = {"key": items[i]["id"], "value": items[i]["name"]}
            else:
                cand = ", ".join(f"{it['id']} ({it['name']})" for it in items[:5])
                print(f"    [!] Cơ sở '{name}' KHÔNG khớp chắc chắn (sim tốt nhất={sc:.2f}) "
                      f"-> để TRỐNG. Ứng viên: {cand}. Thêm vào FACILITY_ALIASES nếu cần.",
                      file=sys.stderr)
        self._fac_cache[key] = result
        return result

    def submit(self, payload):
        r = self.s.post(f"{self.base}/feedbacks", json=payload, timeout=60)
        return r


# ----------------------------------------------------------------------------
# Đọc Excel
# ----------------------------------------------------------------------------
def read_excel(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.active
    rows = list(ws.iter_rows(values_only=True))
    # Header có 2 dòng: dòng 0 = nhóm/section + info, dòng 1 = câu hỏi con.
    # Ghép tiêu đề đầy đủ cho từng cột = (dòng 1 nếu có) else dòng 0.
    h0 = rows[0] if rows else ()
    h1 = rows[1] if len(rows) > 1 else ()
    ncol = max(len(h0), len(h1))
    headers = []
    for c in range(ncol):
        a = h0[c] if c < len(h0) else None
        b = h1[c] if c < len(h1) else None
        # Nếu dòng 1 có nội dung riêng (câu hỏi) thì dùng nó, ngược lại dùng dòng 0
        headers.append((str(b).strip() if b and str(b).strip() else
                         (str(a).strip() if a else "")))
    # Dòng dữ liệu bắt đầu từ index 2
    data = [r for r in rows[2:] if any(v is not None and str(v).strip() for v in r)]
    return headers, data, ncol


# ----------------------------------------------------------------------------
# Xây dựng ánh xạ cột Excel -> trường form
# ----------------------------------------------------------------------------
def build_form_index(form):
    """Trả về danh sách info fields và danh sách câu hỏi (đã phẳng) của form."""
    info = [f for f in form.get("info", []) if f.get("status", True)]
    questions = []  # (sec_index, opt_index, question_dict)
    for si, sec in enumerate(form.get("data", [])):
        for qi, q in enumerate(sec.get("option", [])):
            if q.get("status", True):
                questions.append((si, qi, q))
    return info, questions


def map_columns(headers, info, questions, min_match):
    """
    Ghép mỗi cột Excel với 1 trường info hoặc 1 câu hỏi.
    Trả về:
      info_col[field_key]   = col_index
      q_col[(si,qi)]        = col_index
    Dùng khớp tham lam theo điểm cao nhất, mỗi cột chỉ dùng 1 lần.
    """
    used = set()
    info_col = {}
    q_col = {}

    # Từ khoá phụ cho các trường info mà tiêu đề form không mô tả nội dung
    # (vd trường date có title là một ngày cụ thể "13/05/2026").
    TYPE_HINTS = {
        "date": "thoi gian gui ngay dien phieu ngay",
    }

    # Ưu tiên khớp info fields trước (tiêu đề đặc trưng, ở các cột đầu)
    for f in info:
        title = f.get("title", "")
        hint = TYPE_HINTS.get(f.get("type"), "")
        # Nếu tiêu đề trường không phải chữ (vd date có title là "13/05/2026"),
        # dùng từ khoá gợi ý thay cho tiêu đề để so khớp.
        title_is_texty = bool(re.search(r"[a-zA-ZÀ-ỹ]{3,}", strip_accents(title)))
        if hint and not title_is_texty:
            target = hint
        elif hint:
            target = (title + " " + hint).strip()
        else:
            target = title
        cand = [(c, h) for c, h in enumerate(headers) if c not in used and h]
        if not cand:
            continue
        i, sc = best_match(target, cand, key=lambda x: x[1])
        if i >= 0 and sc >= min_match:
            col = cand[i][0]
            info_col[f["key"]] = col
            used.add(col)

    # Khớp câu hỏi
    for (si, qi, q) in questions:
        content = q.get("content", "")
        cand = [(c, h) for c, h in enumerate(headers) if c not in used and h]
        if not cand:
            continue
        i, sc = best_match(content, cand, key=lambda x: x[1])
        if i >= 0 and sc >= min_match:
            col = cand[i][0]
            q_col[(si, qi)] = col
            used.add(col)

    return info_col, q_col


# ----------------------------------------------------------------------------
# Chuyển 1 dòng Excel -> payload feedback
# ----------------------------------------------------------------------------
def cell(row, col):
    if col is None or col >= len(row):
        return None
    v = row[col]
    if v is None:
        return None
    return v


def build_info_object(row, info, info_col, api):
    """Trả về dict info: {field_key: {key, value}, ...} + title/description rỗng."""
    out = {}
    for f in info:
        fk = f["key"]
        col = info_col.get(fk)
        raw = cell(row, col)
        ftype = f.get("type")
        if raw is None or str(raw).strip() == "":
            continue
        raw_s = str(raw).strip()

        if ftype == "facility_multiselect":
            fac = api.resolve_facility(raw_s)
            if fac:
                out[fk] = {"key": fk, "value": fac}
        elif ftype == "select":
            opts = f.get("option", []) or []
            i, sc = best_match(raw_s, opts, key=lambda o: o.get("value", ""))
            if i >= 0 and sc >= 0.34:
                out[fk] = {"key": fk, "value": {"key": opts[i]["key"],
                                                "value": opts[i]["value"]}}
            else:
                # không khớp option nào -> bỏ qua (tránh gửi giá trị sai)
                print(f"    [~] Trường '{f.get('title')}': giá trị '{raw_s}' "
                      f"không khớp lựa chọn nào -> bỏ trống", file=sys.stderr)
        elif ftype == "date":
            iso = parse_date(raw)
            if iso:
                out[fk] = {"key": fk, "value": iso}
        elif ftype == "number":
            out[fk] = {"key": fk, "value": digits_only(raw_s)}
        else:  # text và các loại khác
            out[fk] = {"key": fk, "value": raw_s}
    return out


def parse_date(raw):
    import datetime
    if isinstance(raw, datetime.datetime):
        return raw.isoformat() + ("Z" if raw.tzinfo is None else "")
    s = str(raw).strip()
    # định dạng "28/05/2026 02:00" hoặc "01/07/2026"
    for fmt in ("%d/%m/%Y %H:%M", "%d/%m/%Y %H:%M:%S", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            dt = datetime.datetime.strptime(s, fmt)
            return dt.isoformat() + "Z"
        except ValueError:
            continue
    return None


def digits_only(s):
    """Giữ lại phần số cho các trường number (vd '1km' -> '1', giữ nguyên nếu là số điện thoại)."""
    m = re.search(r"\d[\d.,]*", s)
    return m.group(0).rstrip(".,") if m else s


def build_submission_data(row, form, q_col):
    """
    Sao chép cấu trúc sections của form và điền đáp án theo từng câu hỏi.
    - score1_5   : điền progress/rating/ratingVote = điểm 0..5
    - single_choice / text / percentage : điền answerValue
    """
    import copy
    sections = copy.deepcopy(form.get("data", []))
    warnings = []
    for si, sec in enumerate(sections):
        for qi, q in enumerate(sec.get("option", [])):
            col = q_col.get((si, qi))
            raw = cell(row, col)
            atype = q.get("answerType", "score1_5")
            if raw is None or str(raw).strip() == "":
                # để trống -> giữ giá trị mặc định (-1) => sẽ bị coi là chưa trả lời
                continue
            raw_s = str(raw).strip()

            if atype == "score1_5":
                sc = score_from_label(raw_s)
                if sc is None:
                    warnings.append(f"câu ({si},{qi}) điểm không nhận dạng: '{raw_s}'")
                    continue
                for fld in ("progress", "rating", "ratingVote"):
                    base = q.get(fld) or {}
                    base = dict(base)
                    base["value"] = sc
                    q[fld] = base
            elif atype == "single_choice":
                opts = q.get("answerOptions", []) or []
                i, s = best_match(raw_s, opts, key=lambda o: str(o.get("value", "")))
                # lưu nhãn dạng chuỗi (đúng như web lưu answerValue)
                if i >= 0 and s >= 0.34:
                    q["answerValue"] = opts[i]["value"]
                else:
                    q["answerValue"] = raw_s  # ghi thẳng nếu là "ghi rõ..."
            elif atype == "percentage":
                q["answerValue"] = digits_only(raw_s)
            else:  # text
                q["answerValue"] = raw_s
    return sections, warnings


def build_payload(row, form, form_id, info, info_col, q_col, api):
    info_obj = build_info_object(row, info, info_col, api)
    submission_data, warns = build_submission_data(row, form, q_col)
    info_full = {"title": "", "description": ""}
    info_full.update(info_obj)
    payload = {
        "user_id": None,
        "form_id": int(form_id),
        "survey_key": None,
        "creator_name": "",  # người dân ẩn danh; có thể đặt từ cột NGƯỜI THỰC HIỆN nếu muốn
        "info": info_full,
        "type": form.get("type", "evaluate"),
        "submission_data": submission_data,
        "status": "pending",
    }
    return payload, warns


# ----------------------------------------------------------------------------
# Main
# ----------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description="Đẩy kết quả khảo sát Excel lên suckhoethudo.vn")
    ap.add_argument("--form", required=True, help="ID của form (vd 20, 21)")
    ap.add_argument("--file", required=True, help="Đường dẫn file Excel kết quả")
    ap.add_argument("--base", default=DEFAULT_BASE)
    ap.add_argument("--dry-run", action="store_true", help="Chỉ xem trước, không gửi")
    ap.add_argument("--submit", action="store_true", help="Gửi thật lên server")
    ap.add_argument("--limit", type=int, default=None)
    ap.add_argument("--start", type=int, default=1, help="Bắt đầu từ dòng dữ liệu thứ N (1-based)")
    ap.add_argument("--min-score-match", type=float, default=0.4)
    ap.add_argument("--sleep", type=float, default=0.15, help="Nghỉ giữa các request (giây)")
    args = ap.parse_args()

    if not args.dry_run and not args.submit:
        print("Chọn --dry-run (xem trước) hoặc --submit (gửi thật).", file=sys.stderr)
        sys.exit(2)

    api = Api(args.base)
    print(f"→ Tải định nghĩa form {args.form} ...")
    form = api.get_form(args.form)
    print(f"  Form: {form.get('name')}  (type={form.get('type')})")

    info, questions = build_form_index(form)
    headers, data, ncol = read_excel(args.file)
    print(f"  Excel: {len(data)} dòng dữ liệu, {ncol} cột")

    info_col, q_col = map_columns(headers, info, questions, args.min_score_match)

    # In bảng ánh xạ để người dùng kiểm tra
    print("\n=== ÁNH XẠ TRƯỜNG THÔNG TIN ===")
    for f in info:
        col = info_col.get(f["key"])
        h = headers[col] if col is not None else "(KHÔNG KHỚP)"
        print(f"  [{f['key']}] {f.get('title','')[:45]:47} <- cột {col}: {h[:45]}")
    unmatched_q = 0
    print("\n=== ÁNH XẠ CÂU HỎI ===")
    for (si, qi, q) in questions:
        col = q_col.get((si, qi))
        if col is None:
            unmatched_q += 1
            print(f"  ({si},{qi}) [{q.get('answerType')}] {q.get('content','')[:40]:42} <- (KHÔNG KHỚP)")
    matched_q = len(questions) - unmatched_q
    print(f"  ... {matched_q}/{len(questions)} câu hỏi đã khớp cột "
          f"({unmatched_q} chưa khớp).")

    if unmatched_q:
        print("\n[!] Có câu hỏi chưa khớp cột — kiểm tra lại tiêu đề Excel hoặc giảm --min-score-match.")

    # Xử lý từng dòng
    start_idx = max(0, args.start - 1)
    subset = data[start_idx:]
    if args.limit:
        subset = subset[:args.limit]

    print(f"\n=== {'XEM TRƯỚC' if args.dry_run else 'GỬI'} {len(subset)} DÒNG ===")
    ok = fail = 0
    for n, row in enumerate(subset, start=start_idx + 1):
        payload, warns = build_payload(row, form, args.form, info, info_col, q_col, api)
        # đếm số câu đã trả lời
        answered = 0
        for sec in payload["submission_data"]:
            for q in sec.get("option", []):
                rv = (q.get("ratingVote") or {}).get("value")
                if (rv is not None and rv != -1) or q.get("answerValue") not in (None, "", -1):
                    answered += 1
        fac = payload["info"].get(next((f["key"] for f in info
                                        if f.get("type") == "facility_multiselect"), None), {})
        fac_name = (fac.get("value") or {}).get("value") if isinstance(fac, dict) else ""

        if args.dry_run:
            print(f"  Dòng {n}: {answered} câu trả lời"
                  + (f", cơ sở='{fac_name}'" if fac_name else "")
                  + (f"  [cảnh báo: {'; '.join(warns)}]" if warns else ""))
            if n == start_idx + 1:
                # in mẫu payload dòng đầu
                import json
                print("\n  --- MẪU PAYLOAD (dòng đầu) ---")
                print("  " + json.dumps(payload, ensure_ascii=False)[:900] + " ...")
            ok += 1
        else:
            r = api.submit(payload)
            if r.status_code in (200, 201) and r.json().get("success"):
                fid = r.json()["data"]["id"]
                ok += 1
                print(f"  Dòng {n}: OK (id={fid}, {answered} câu)"
                      + (f", cơ sở='{fac_name}'" if fac_name else ""))
            else:
                fail += 1
                print(f"  Dòng {n}: LỖI {r.status_code} {r.text[:150]}", file=sys.stderr)
            time.sleep(args.sleep)

    print(f"\nXong. Thành công: {ok}, Lỗi: {fail}"
          + ("  (chế độ xem trước — chưa gửi gì lên server)" if args.dry_run else ""))


if __name__ == "__main__":
    main()
