# Manual del desarrollador

Para quien cambie el código de la app después de que el equipo se vaya. Explica cómo está organizado el código, dónde vive cada ajuste, cómo correr las pruebas y cómo hacer y publicar un cambio. Instalar y operar el servidor está en el manual de operaciones, que no es público.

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

| Carpeta | Qué tiene |
|---|---|
| `backend/routes/api.php` | Todas las rutas de la API, agrupadas por rol |
| `backend/app/Http/Controllers/` | Reciben cada pedido y devuelven la respuesta |
| `backend/app/Services/` | Las reglas: Check In, sesiones, respaldos, registro, cuentas del staff, auditoría |
| `backend/app/Http/Middleware/` | Los controles de cada ruta, como el rol y el tiempo sin actividad del staff |
| `backend/app/Models/` y `backend/database/migrations/` | Los datos y las tablas |
| `backend/config/` | Los ajustes del backend (tabla de abajo) |
| `backend/routes/console.php` | Las tareas programadas: cierre de sesiones a las 2 horas, respaldos, borrado de datos vencidos |
| `backend/tests/` | Pruebas del backend |
| `frontend/src/user/` | Las pantallas del teléfono |
| `frontend/src/staff/` | Las pantallas del dashboard, una carpeta por pantalla |
| `frontend/src/components/` y `frontend/src/dashboard/` | Piezas compartidas y el menú del dashboard |
| `frontend/src/i18n/` | Todos los textos, en `es.ts` y `en.ts` |
| `frontend/e2e/`, `frontend/e2e-paths/` | Pruebas en el navegador |
| `docker/`, `docker-compose.yml` | Los contenedores: proxy, PHP, base de datos |
| `deploy/install.sh` | Instala y actualiza el servidor de producción |
| `.github/workflows/` | Las pruebas que GitHub corre en cada pull request |

La [guía de la documentación](../README.md#for-developers-where-the-code-is) tiene la misma lista con más detalle.

## Correr la app en tu computadora

Sigue el [README](../../README.md#local-containers): "Local containers", luego "First run, step by step" y "Frontend (React PWA)". En resumen, instalas Docker Desktop y Node 22, levantas los contenedores y abres <http://localhost:8080>.

Para tener datos de prueba, carga los datos falsos:

```powershell
docker compose exec app php artisan migrate:fresh --seed
```

Esto borra tu base de datos local. Después puedes entrar con estas cuentas falsas, todas con la contraseña `password`:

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

1. Empieza con un issue de GitHub que diga qué cambiar y cómo saber que está listo.
2. Crea una rama desde `main` con el número del issue, por ejemplo `131-fix-occupancy`.
3. Escribe el código y sus pruebas. Si añades un texto, ponlo en `es.ts` y en `en.ts` con la misma clave. Si añades una ruta o una migración, sigue las [convenciones de la API](../design/api-conventions.md).
4. Corre las pruebas de lo que tocaste y el control de estilo.
5. Abre un pull request que diga `Closes #` y el número del issue.
6. Otra persona lo revisa. Cuando lo aprueba y los checks pasan, se une a `main`.

La [guía de la documentación](../README.md#how-a-feature-gets-built) tiene estos pasos con el resto del proceso del proyecto.

## Publicar un cambio

El servidor corre lo que está en `main`. Después de unir el cambio, en el servidor:

```bash
bash ~/app/deploy/install.sh update
```

Hace un respaldo, pone la app en mantenimiento, baja el código nuevo, corre las migraciones y vuelve a abrir la app. Para volver a una versión anterior, y lo que hacer si un paso falla, lee "Update and roll back" en el [README](../../README.md#update-and-roll-back).

Avisa a los Administradores antes de publicar: la app queda en mantenimiento mientras corre la actualización.
