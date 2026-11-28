import json, io
import numpy as np
import openpyxl

book = None
codes = []
names = []
L = None
M = None
V = None
sheets = []
valid = False

def emit(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False)

def detect_classification(n):
    mapping = {
        380: '기본부문 (380부문)',
        165: '소분류 (165부문)',
        83: '중분류 (83부문)',
        33: '대분류 (33부문)'
    }
    return mapping.get(n, f'사용자 정의 분류 ({n}부문)')

def is_sector_code(val):
    if val is None:
        return False
    s = str(val).strip()
    if not s or not s.isdigit():
        return False
    return int(s) < 9000

def find_sheet(candidates):
    for name in candidates:
        if name in book:
            return name
    for s in book:
        for c in candidates:
            if c in s:
                return s
    raise ValueError(f'필수 시트를 찾을 수 없습니다: {candidates}')

def initialize(raw):
    global book, codes, names, L, M, V, sheets, valid
    wb = openpyxl.load_workbook(io.BytesIO(bytes(raw)), read_only=True, data_only=True)
    book = {s: list(wb[s].values) for s in wb.sheetnames}
    wb.close()
    sheets = list(book)

    s_ad = find_sheet(['국산투입계수(Ad)', '국산투입계수'])
    s_am = find_sheet(['수입투입계수(Am)', '수입투입계수'])
    s_a  = find_sheet(['총투입계수(A)', '총투입계수'])
    s_l  = find_sheet(['생산유발계수'])
    s_m  = find_sheet(['수입유발계수'])
    s_v  = find_sheet(['부가가치유발계수'])

    base = book[s_ad]
    codes = [str(c).strip() for c in base[4][2:] if is_sector_code(c)]
    if len(codes) < 2 or len(set(codes)) != len(codes):
        raise ValueError('유효한 산업 부문 코드를 인식할 수 없습니다. 한국은행 산업연관표 양식인지 확인하세요.')

    nm = {str(r[0]).strip(): str(r[1]).strip() for r in base[6:] if r and len(r) > 1 and r[0] is not None}
    names = [nm[c] for c in codes]

    def matrix(sheet_name):
        rows = book[sheet_name]
        ri = {str(r[0]).strip(): i for i, r in enumerate(rows) if r and r[0] is not None}
        ci = {str(c).strip(): i for i, c in enumerate(rows[4]) if c is not None}
        a = np.array([[rows[ri[c]][ci[k]] for k in codes] for c in codes], dtype=float)
        if not np.isfinite(a).all():
            raise ValueError(sheet_name + ': 비수치 또는 결측 데이터가 포함되어 있습니다.')
        return a

    L = matrix(s_l)
    M = matrix(s_m)
    V = matrix(s_v)
    ad = matrix(s_ad)
    am = matrix(s_am)

    rows_a = book[s_a]
    ci_a = {str(c).strip(): i for i, c in enumerate(rows_a[4]) if c is not None}
    vr = next((r for r in rows_a if r and r[0] is not None and str(r[0]).strip() == '9690'), None)
    if vr is None:
        vr = next((r for r in rows_a if r and len(r) > 1 and r[1] is not None and '부가가치계' in str(r[1])), None)
    if vr is None:
        raise ValueError('총투입계수 시트에서 부가가치계(9690) 행을 찾을 수 없습니다.')

    v = np.array([vr[ci_a[c]] for c in codes], dtype=float)
    n = len(codes)
    residuals = {
        '생산유발_잔차((I-Ad)L-I)': float(np.max(np.abs((np.eye(n) - ad) @ L - np.eye(n)))),
        '수입유발_잔차(Am*L-M)': float(np.max(np.abs(am @ L - M))),
        '부가가치유발_잔차(v*L-V)': float(np.max(np.abs(v[:, None] * L - V)))
    }
    valid = max(residuals.values()) < 1e-7
    if not valid:
        raise ValueError('계수 항등식 검증 실패: ' + str(residuals))

    # 전·후방 연쇄효과 (영향력계수, 감응도계수) 산출
    col_sums = L.sum(axis=0)
    row_sums = L.sum(axis=1)
    mean_all = float(L.sum() / n)
    backward = col_sums / mean_all
    forward = row_sums / mean_all

    linkage = [
        {
            'code': c,
            'name': nm_str,
            'backward': float(b),
            'forward': float(fw)
        }
        for c, nm_str, b, fw in zip(codes, names, backward, forward)
    ]

    return emit({
        'classification': detect_classification(n),
        'sectors': [{'code': c, 'name': nm_str} for c, nm_str in zip(codes, names)],
        'sheets': sheets,
        'residuals': residuals,
        'linkage': linkage
    })

def explore(sheet, rowcode):
    rows = book[sheet]
    choices = [
        {'code': str(r[0]).strip(), 'name': str(r[1]).strip()}
        for r in rows[6:]
        if r and len(r) > 1 and r[0] is not None and r[1] is not None
    ]
    chosen = next((r for r in rows[6:] if r and r[0] is not None and str(r[0]).strip() == rowcode), None)
    if chosen is None:
        chosen = next((r for r in rows[6:] if r and len(r) > 1 and r[0] is not None and r[1] is not None), None)
    cells = []
    for i in range(2, len(rows[4])):
        if rows[4][i] is None:
            continue
        val = chosen[i] if i < len(chosen) else None
        if isinstance(val, (float, int)):
            val = float(val)
        elif val is not None:
            val = str(val)
        cells.append({
            'code': str(rows[4][i]).strip(),
            'name': str(rows[5][i] or '').strip(),
            'value': val
        })
    raw_unit = str(rows[3][0] or '').strip() if rows[3] else ''
    if not raw_unit or '係数' in raw_unit or '계수' in raw_unit:
        unit_desc = '무차원 계수 / 비율 (행·열 명칭 확인)'
    else:
        unit_desc = raw_unit
    return emit({
        'rows': choices,
        'selected': str(chosen[0]).strip(),
        'name': str(chosen[1]).strip(),
        'unit': unit_desc,
        'cells': cells
    })

def simulate(payload):
    if not valid:
        raise ValueError('검증된 산업연관표 데이터가 없습니다.')
    shocks = json.loads(payload)
    f = np.zeros(len(codes))
    for s in shocks:
        a = float(s['amount'])
        if not np.isfinite(a) or a < 0:
            raise ValueError('수요 증가액은 유한한 0 이상의 수여야 합니다.')
        f[codes.index(s['code'])] += a
    if not f.sum() > 0:
        raise ValueError('한 산업 이상의 양(+)의 수요 증가액을 입력하세요.')
    x = L @ f
    m = M @ f
    v = V @ f
    result = [
        {
            'code': c,
            'name': n,
            'production': float(a),
            'imports': float(b),
            'valueAdded': float(d)
        }
        for c, n, a, b, d in zip(codes, names, x, m, v)
    ]
    result.sort(key=lambda r: r['production'], reverse=True)
    return emit({
        'demand': float(f.sum()),
        'production': float(x.sum()),
        'imports': float(m.sum()),
        'valueAdded': float(v.sum()),
        'multiplier': float(x.sum() / f.sum()),
        'rows': result
    })
