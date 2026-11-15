FROM python:3.12-slim-bookworm@sha256:935c3c5b12357a7e10caa9c1e6ca5692344d97cf229832ef584be2cec9fc03df
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 STOCKFISH_PATH=/opt/stockfish-engine
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes -r requirements.txt
RUN python - <<'PY'
import hashlib,io,pathlib,tarfile,urllib.request
url='https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-arm64-universal.tar.gz'
data=urllib.request.urlopen(url,timeout=180).read()
assert hashlib.sha256(data).hexdigest()=='fe26cfd1d9db4c8af3d21e24d9ff34cacb31c1f940085a7583da11796f2bac01'
root=pathlib.Path('/opt/stockfish');root.mkdir()
with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as archive:
    archive.extractall(root,filter='data')
files=[p for p in root.rglob('*') if p.is_file()]
print('Stockfish files:',*[str(p.relative_to(root)) for p in files if 'stockfish' in p.name.lower()])
candidates=[p for p in files if p.name=='stockfish-linux-arm64-universal']
assert candidates,'Stockfish launcher missing'
launcher=candidates[0]
pathlib.Path('/opt/stockfish-engine').symlink_to(launcher)
PY
COPY analysis.py app.py test_analysis.py NOTICE.md COPYING.txt ./
RUN useradd --uid 10001 --no-create-home analysis
USER 10001
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8092/health',timeout=2)"
EXPOSE 8092
CMD ["python","app.py"]
