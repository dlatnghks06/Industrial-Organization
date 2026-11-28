# 산업연관표 충격 실험 및 보고서 분석 웹앱

## 폴더 구성
- `index.html`: 메인 UI (원자료 탐색, 시뮬레이션, 충격 파급 도달 범위, 충격량 변화 실험)
- `app.js`: 화면 제어, 도달 범위 계산, 배율 스윕 실험 및 CSV 내보내기
- `style.css`: 스타일시트
- `worker.js`: Pyodide Web Worker
- `model.py`: 산업연관표 파싱 및 행렬 연산
- `data/io-2023.xlsx`: 한국은행 2023년 산업연관표 엑셀 파일 (직접 배치 필요)

## 실행 방법
```bash
python -m http.server 8000
```
브라우저에서 `http://localhost:8000` 접속 후 **기본부문 불러오기**를 클릭하세요.
