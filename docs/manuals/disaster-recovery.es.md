# Plan de recuperación ante desastres

Para el director del Gimnasio de Pesas y para la persona que cuida el servidor. Dice qué hacer en tres casos: la app o sus datos se dañan, alguien entra sin permiso al servidor, o el servidor se pierde y hay que montarlo otra vez.

Imprímelo y guarda una copia en la oficina del gimnasio y otra con la persona responsable del servidor. No lo guardes solo en el servidor.

[English version](disaster-recovery.en.md)

## A quién llamar

| Rol | Nombre | Teléfono o correo |
|---|---|---|
| Director del gimnasio | ____ | ____ |
| Administrador que descarga la copia del viernes | ____ | ____ |
| Persona responsable del servidor | ____ | ____ |
| Contacto fuera de horario | ____ | ____ |
| Oficina de sistemas de la universidad (CTI) | ____ | ____ |

El director del gimnasio es quien habla con CTI: para avisar de un problema de red, dominio, puertos web o correo, y para pedir un servidor nuevo. El [manual del Administrador](admin.es.md#mensaje-para-la-oficina-de-sistemas-cti) tiene un mensaje listo para enviar.

## Qué se guarda

Cada copia tiene toda la base de datos (cuentas, autorizaciones, visitas, el roster, horarios, avisos y el registro de auditoría) y todas las fotos.

| Copia | Cuándo | Quién la hace | Dónde se guarda | Cuántas |
|---|---|---|---|---|
| Automática | La app revisa cada noche a las 2:00 AM y hace una cuando la copia más reciente tiene 14 días | La app | `~/backups`, en el disco del servidor | Las 2 más recientes, contando las manuales |
| Manual | Cuando un Administrador hace clic en **Respaldar ahora**, y antes de cada actualización de la app | Un Administrador, o la actualización | `~/backups`, en el disco del servidor | Igual que la anterior |
| Descarga del viernes | Cada viernes | Un Administrador ([pasos](admin.es.md#descargar-la-copia-del-viernes)) | La computadora del Administrador, fuera del servidor | Las 2 más recientes |

La descarga del viernes es la única copia fuera del servidor. Si se pierde el disco del servidor, las copias de `~/backups` se pierden con él.

No están en ninguna copia: los archivos de configuración del servidor y el set de ejercicios de la guía de máquinas. La llave de la tienda está en la copia, pero un servidor nuevo no la puede leer. Después de reinstalar, la persona responsable del servidor repone todo eso.

## Quién puede abrir las copias

Las copias tienen los datos personales y las fotos de todas las personas.

- Las copias del servidor están cifradas con la llave de la app (`APP_KEY` en `~/app/backend/.env`, en el servidor). Solo los Administradores pueden restaurarlas o descargarlas, desde la pantalla **Respaldos**.
- La descarga del viernes está cifrada con una contraseña que el Administrador escribe al descargarla (al menos 10 caracteres). Sin esa contraseña nadie puede abrirla, ni siquiera el equipo que hizo la app. Guarda la contraseña separada del archivo.

## Cuántos datos se pueden perder

- **El servidor sigue funcionando:** la app vuelve a la copia más reciente del servidor. Con la rutina del viernes, esa copia tiene como mucho una semana. Sin ella, hasta 14 días.
- **El servidor se perdió:** la app vuelve a la última descarga del viernes, así que se pierde hasta una semana de datos. Si se saltó un viernes, más.

Lo que se entró después de la copia hay que entrarlo otra vez. Las visitas de mientras la app no funciona van en la hoja de papel y se pasan después ([manual del personal](staff.es.md#pasar-la-hoja-de-papel-a-la-app)).

Nadie ha medido todavía una restauración. Escribe aquí el tiempo de la primera prueba anual: ____

## Caso 1: la app o la base de datos se dañó

La app muestra errores, o hay datos mal o que faltan.

1. El personal pasa a la hoja de papel ([manual del personal](staff.es.md#si-la-app-no-funciona)).
2. Si el dashboard abre, un Administrador descarga una copia en **Respaldos** antes de que alguien toque el servidor.
3. Si solo los datos están mal, un Administrador restaura la copia buena más reciente: [Restaurar una copia](admin.es.md#restaurar-una-copia).
4. Si la app se dañó justo después de una actualización, la persona responsable del servidor vuelve a la versión anterior: [Update and roll back](../../README.md#update-and-roll-back). Para deshacer también los cambios en la base de datos, se restaura la copia que hizo la actualización.
5. Si el dashboard no abre y el servidor no se puede arreglar, sigue el caso 3.

## Caso 2: alguien entró sin permiso al servidor

Hay cambios que nadie del equipo hizo (revisa el **Registro de auditoría**), cuentas desconocidas, o CTI avisa del servidor.

1. El director del gimnasio avisa a CTI enseguida. El personal pasa a la hoja de papel.
2. No confíes en el servidor ni en las copias que tiene. Usa la última descarga del viernes de antes de la entrada.
3. El director del gimnasio pide a CTI un servidor nuevo, y la persona responsable del servidor restaura esa copia en él, como en el caso 3. Al restaurar se cierran todas las sesiones.
4. En el servidor nuevo, guarda otra vez la llave de la tienda con una llave nueva hecha en la tienda: [Reemplazar la llave de la tienda](admin.es.md#reemplazar-la-llave-de-la-tienda).
5. Todo el equipo cambia su contraseña. Para eso tiene que funcionar el correo del servidor.
6. Deja el servidor viejo apagado hasta que CTI diga qué hacer con él.

## Caso 3: el servidor se perdió y hay que montarlo otra vez

Falló el equipo, se perdió el disco, o hay que reinstalar el servidor.

1. El personal pasa a la hoja de papel.
2. El director del gimnasio pide a CTI un servidor nuevo, o el mismo borrado. Los requisitos están en [Production (CTI VM)](../../README.md#production-cti-vm), en "Before you start you need".
3. El Administrador da a la persona responsable del servidor la última descarga del viernes y su contraseña.
4. La persona responsable del servidor monta el servidor nuevo y carga la copia: [Restore on a new server](../../README.md#restore-on-a-new-server). Pide la contraseña antes de instalar nada.
5. La persona responsable del servidor guarda otra vez la llave de la tienda y copia el set de ejercicios de la guía de máquinas.
6. Todos inician sesión con la contraseña que tenían cuando se hizo la copia. Después el personal pasa las hojas de papel a la app.

## Prueba de restauración, una vez al año

Una vez al año, la persona responsable del servidor restaura la última descarga del viernes en una máquina de prueba, con los pasos de [Restore on a new server](../../README.md#restore-on-a-new-server), y revisa que un Administrador pueda iniciar sesión y que estén las visitas más recientes. Anótalo:

| Fecha | Copia usada | Quién la hizo | Cuánto tardó | Resultado |
|---|---|---|---|---|
| ____ | ____ | ____ | ____ | ____ |

## Mantén este plan al día

Léelo otra vez cuando cambien el director, los Administradores o la persona responsable del servidor, y llena los nombres de arriba.
