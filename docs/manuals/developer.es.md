# Manual del desarrollador

Para quien cambie el código de la app después de que el equipo se vaya. Explica cómo está organizado el código, dónde vive cada ajuste, cómo correr las pruebas y cómo hacer y publicar un cambio. Instalar y operar el servidor se explica en el README, sección [Production (CTI VM)](../../README.md#production-cti-vm).

[English version](developer.en.md)

## Antes de empezar

- La [guía de la documentación](../README.md) explica los códigos que verás (`REQ-F-12`, `E-31`, `S-01`) y dónde está cada documento.
- La [arquitectura](../design/architecture.md) muestra cómo se conectan las piezas.
- Las [convenciones de la API](../design/api-conventions.md) son las reglas de cada ruta del backend. Léelas antes de añadir una ruta o una migración.

## Cómo está organizado el código

La app tiene dos partes que corren en contenedores de Docker:

- **Backend:** Laravel (PHP) con PostgreSQL. Guarda los datos y aplica las reglas.
- **Frontend:** una PWA en React y TypeScript, hecha con Vite. Es la app del teléfono (Usuarios) y el dashboard de la recepción (Staff y Administradores).

Un proxy nginx sirve la PWA y envía `/api` al backend, así el navegador ve una sola dirección.

La [guía de la documentación](../README.md#for-developers-where-the-code-is) lista cada carpeta y lo que tiene: rutas, controladores, servicios, middleware, modelos, tareas programadas, pantallas, textos, pruebas y contenedores.

## Correr la app en tu computadora

Sigue el [README](../../README.md#local-containers): "Local containers", luego "First run, step by step" y "Frontend (React PWA)". En resumen, instalas Docker Engine (dentro de Ubuntu en WSL 2 en Windows, o directo en Linux) y Node 22, levantas los contenedores y abres <http://localhost:8080>. Docker Desktop también funciona si puedes usarlo gratis; el README explica por qué recomendamos Docker Engine.

Para tener datos de prueba, carga los datos falsos:

```powershell
docker compose exec app php artisan migrate:fresh --seed
```

Esto borra tu base de datos local. Córrelo solo en tu computadora, nunca en el servidor. Después puedes entrar con estas cuentas falsas, todas con la contraseña `password`:

| Cuenta | Dónde entra |
|---|---|
| `admin@example.com` | Dashboard, como Administrador: <http://localhost:8080/staff> |
| `staff@example.com` | Dashboard, como Staff |
| `pago-activo@example.com` | App del teléfono, socio con membresía activa: <http://localhost:8080/sign-in> |

Los correos que manda la app (invitaciones, enlaces de contraseña) llegan a Mailpit: <http://localhost:8080/mailpit/>.

## Ajustes y dónde vive cada uno

| Ajuste | Dónde vive |
|---|---|
| Puerto local, base de datos y correo de los contenedores | `.env` en la raíz (copia de `.env.example`) |
| Ajustes de Laravel: modo, clave, correo, tienda (WooCommerce), sesión | `backend/.env` (copia de `backend/.env.example`) |
| Zona de Check In (centro, radio, precisión) y tope de ocupación | `CHECK_IN_*` y `GYM_OCCUPANCY_MAX` en `backend/.env`; se leen en `backend/config/check_in.php` |
| Carpeta de respaldos | `BACKUP_PATH` en `backend/.env`; se lee en `backend/config/backups.php` |
| Enlace de atletas (horas, límite por día), versión y texto del relevo, versión del aviso de privacidad | `backend/config/registration.php` |
| Vencimiento del enlace de contraseña (60 minutos) | `backend/config/auth.php` |
| Tiempo sin actividad del dashboard (Staff 2 horas, Administrador 20 minutos) | `backend/app/Http/Middleware/EnsureStaffSessionIsActive.php` |
| Hora de las tareas programadas | `backend/routes/console.php` |
| Textos de las pantallas | `frontend/src/i18n/es.ts` y `en.ts` |
| Versión de Node | `frontend/.nvmrc` |
| Ajustes del servidor de producción | `~/app/.env`, `~/app/backend/.env`, `~/deploy/prod.yml` y `~/edge/Caddyfile` en el servidor. El [README](../../README.md#production-cti-vm) explica cada uno |

Nunca subas a git un `.env` con valores reales.

## Correr las pruebas

- Backend: los comandos de "Everyday commands" en el [README](../../README.md#everyday-commands). Corre las pruebas y el control de estilo antes de abrir un pull request.
- Frontend: los comandos de "Frontend (React PWA)" en el [README](../../README.md#frontend-react-pwa): `npm run lint`, `npm test` y `npm run test:e2e`.
- Qué prueba cada caso y con qué datos: el [plan de pruebas](../testing/test-plan.md).

GitHub corre las mismas pruebas en cada pull request (`backend.yml` y `frontend.yml`). El resultado sale como un check en el pull request.

## Hacer un cambio

Sigue "How a feature gets built" en la [guía de la documentación](../README.md#how-a-feature-gets-built): issue, rama, código y pruebas, pull request, revisión. Pon cada texto nuevo en `es.ts` y en `en.ts` con la misma clave. Si añades una ruta o una migración, sigue las [convenciones de la API](../design/api-conventions.md).

## Rehacer los manuales impresos

Los PDF de `docs/manuals/print/` salen de estos manuales y de las hojas de una página (los archivos `*.html` de esa carpeta). Si cambias un manual o una hoja, vuelve a generarlos en Windows, con Microsoft Edge instalado:

```powershell
cd frontend; npm ci; cd ..
py -m pip install markdown qrcode pymupdf
py docs/manuals/print/build.py
```

El script dice cuántas páginas tiene cada PDF y se detiene con un error si una hoja ya no cabe en una página. Si añades una carpeta al final (por ejemplo `py docs/manuals/print/build.py preview`), también guarda un PNG de cada página. Haz commit de los PDF junto con el cambio.

## Publicar un cambio

El servidor corre lo que está en `main`, y nunca se conecta a GitHub ni a Docker Hub. Después de unir el cambio, haz un paquete de `main` en tu computadora y cópialo al servidor ("Make a package" en el [README](../../README.md#make-a-package)). Luego, en el servidor:

```bash
bash ~/app/deploy/install.sh update ~/natatorio-<commit>.tar.gz
```

Hace un respaldo, pone la app en mantenimiento, pone el código y las imágenes del paquete, corre las migraciones y vuelve a abrir la app. Guarda tus propios cambios a los ajustes del servidor y solo actualiza los que todavía tienen un valor viejo por defecto, y muestra cada cambio. Para volver a una versión anterior, y lo que hacer si un paso falla, lee "Update and roll back" en el [README](../../README.md#update-and-roll-back).

Si se pierde el servidor, `bash install.sh restore <paquete> <copia> <dominio>` monta un servidor nuevo con la última copia descargada de la pantalla de Respaldos, con su contraseña. Los pasos están en "Restore on a new server" en el [README](../../README.md#restore-on-a-new-server).

Avisa a los Administradores antes de publicar: la app queda en mantenimiento mientras corre la actualización.
