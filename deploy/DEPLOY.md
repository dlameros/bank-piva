# Деплой «Банк пива» на VPS (Ubuntu 24.04)

Минимальные требования: **1 vCPU, 512–1024 МБ RAM, 10–15 ГБ SSD/NVMe**, Ubuntu 24.04, локация РФ.

## 1. Установка Node.js 24 и Caddy (один раз)
```bash
apt update && apt install -y curl debian-keyring debian-archive-keyring apt-transport-https
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
node -v  # должно быть v24.x

curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | tee /etc/apt/sources.list.d/caddy-stable.list
apt update && apt install -y caddy
```

## 2. Загрузка проекта и базы
С локального ПК (PowerShell):
```powershell
# Упаковать код (без node_modules и .git), но с текущей базой data/bank.sqlite3
cd C:\Users\Dlameros\.gemini\antigravity\scratch\bank-piva
tar -czf ..\bank-piva-deploy.tar.gz --exclude=node_modules --exclude=.git --exclude=uploads .
scp ..\bank-piva-deploy.tar.gz root@<IP_СЕРВЕРА>:/tmp/
```

На сервере:
```bash
mkdir -p /opt/bank-piva/uploads
tar -xzf /tmp/bank-piva-deploy.tar.gz -C /opt/bank-piva
cd /opt/bank-piva
npm ci --omit=dev
rm -f /tmp/bank-piva-deploy.tar.gz
```

## 3. Секреты (`.env`)
```bash
cat > /opt/bank-piva/.env << 'EOF'
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
ADMIN_PASSWORD=ПРИДУМАЙ_ДЛИННЫЙ_ПАРОЛЬ
SESSION_SECRET=СГЕНЕРИРУЙ_32_СИМВОЛА_ИЛИ_УДАЛИ_СТРОКУ
# Если заходишь пока по http://IP без домена и HTTPS — раскомментируй строку ниже:
# COOKIE_SECURE=false
EOF
chmod 600 /opt/bank-piva/.env
```
Сгенерировать `SESSION_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

## 4. Автозапуск (`systemd`)
```bash
cp /opt/bank-piva/deploy/bank-piva.service /etc/systemd/system/bank-piva.service
systemctl daemon-reload
systemctl enable --now bank-piva
systemctl status bank-piva --no-pager
```

## 5. Прокси и HTTPS (Caddy)
- **С доменом:** в `/opt/bank-piva/deploy/Caddyfile` замени `example.ru` на свой домен (A-запись на `<IP_СЕРВЕРА>`).
- **Без домена (по голому IP):** замени `example.ru` на `:80`, и в `.env` обязательно поставь `COOKIE_SECURE=false` (и перезапусти `systemctl restart bank-piva`).

```bash
cp /opt/bank-piva/deploy/Caddyfile /etc/caddy/Caddyfile
systemctl reload caddy
```

## 6. Проверка и бэкап
- Логи: `journalctl -u bank-piva -f`
- Файлы студентов лежат в `/opt/bank-piva/uploads/`, база — в `/opt/bank-piva/data/bank.sqlite3`.
- Скачать свежий бэкап к себе на ПК:
  ```powershell
  scp -r root@<IP_СЕРВЕРА>:/opt/bank-piva/data root@<IP_СЕРВЕРА>:/opt/bank-piva/uploads .\backup-bank-piva
  ```
