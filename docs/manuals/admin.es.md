# Manual del Administrador del gimnasio

Para las secretarias del Departamento de Actividades Atléticas que administran la app del Gimnasio de Pesas. Explica las tareas de cada término, las cuentas del equipo, los respaldos y qué hacer si algo falla.

[English version](admin.en.md)

## Antes de empezar

- Entra en `https://gimnasiopesas.uprm.edu/staff` con tu correo y tu contraseña. Los pasos para la primera vez, la contraseña olvidada y la cuenta desactivada son los mismos del [manual del personal](staff.es.md#tu-cuenta).
- Como Administrador ves todo lo que ve el personal (Sesiones activas, Buscar persona, Roster de atletas) y además la sección **Administración** del menú. Para las pantallas del personal, usa el [manual del personal](staff.es.md).
- Si pasas 20 minutos sin usar el dashboard, la sesión se cierra sola. Inicia sesión otra vez.
- El primer Administrador lo crea quien instala el servidor. Después, cada Administrador puede invitar a otros.

**Aviso:** por ahora el correo no sale del servidor, porque falta que la oficina de sistemas de la universidad lo autorice. Hasta entonces, en producción no funcionan el registro de atletas por enlace de correo, las invitaciones al personal ni **¿Olvidaste tu contraseña?**. Mientras tanto, el personal registra a los atletas en persona y los cambios de contraseña esperan. Este aviso se quita cuando el correo funcione.

## Al empezar cada término

Haz esto antes del primer día de clases:

1. Crea el término nuevo (ver Términos).
2. Revisa el roster de atletas: añade a los atletas nuevos y retira a los que ya no están (ver Roster de atletas).

Sin un término activo, nadie puede recibir una autorización nueva. Si hoy no hay término activo, las pantallas lo dicen con **Sin término activo**.

## Términos

Un término es un semestre o un verano, con su fecha de inicio y de fin. Las autorizaciones terminan cuando termina su término.

### Crear un término

1. En el menú, haz clic en **Términos**.
2. Haz clic en **Crear término**.
3. Escribe el nombre del término, la fecha de inicio y la fecha de fin.
4. Haz clic en **Guardar término**.

Las fechas no pueden coincidir con las de otro término. Si coinciden, la app te dice con cuál; corrige las fechas y guarda otra vez.

### Corregir un término

1. Haz clic en **Editar** en la fila del término.
2. Cambia las fechas.
3. Haz clic en **Guardar cambios**.

Las autorizaciones de ese término terminan en la nueva fecha de fin. Los términos nunca se borran. Para ver los anteriores, haz clic en **Ver términos pasados**.

## Roster de atletas

El roster es la lista de atletas que pueden usar el gimnasio. Es una sola lista que sigue de un término al otro: un atleta se queda hasta que lo retiras. Para manejarla, haz clic en **Gestionar atletas** en el menú.

### Cargar la lista de atletas

Cuando recibas la lista de un deporte:

1. Haz clic en **Añadir atleta**.
2. Escribe el deporte.
3. Escribe el nombre completo, el número de estudiante completo (9 dígitos) y el correo institucional del primer atleta.
4. Haz clic en **Guardar y añadir otro**. El deporte se queda escrito y el formulario sigue abierto.
5. Repite el paso 3 y el 4 con cada atleta de ese deporte.
6. Al terminar, haz clic en **Cerrar**.

Si sale **Este número ya está en el roster**, ese número de estudiante ya es de otro atleta. Revisa el número.

El atleta recibe acceso cuando se registra en la app con su número de estudiante. El [manual del usuario](user.es.md#registrarte-como-atleta) explica cómo.

### Corregir los datos de un atleta

Haz clic en **Editar** en su fila, cambia los datos y haz clic en **Guardar cambios**.

### Retirar a un atleta

1. Haz clic en **Retirar** en su fila.
2. Confirma con **Retirar atleta**.

Su Gym ID deja de valer en ese momento y no podrá hacer más Check In. Si está dentro, su sesión sigue abierta hasta que se cierre.

Para ver a los retirados, usa el filtro **Retirado**.

### Restituir a un atleta

1. Filtra por **Retirado** y haz clic en **Restituir** en su fila.
2. Escribe el motivo (al menos 10 caracteres).
3. Haz clic en **Restituir**.

El motivo queda en el registro de auditoría. No se puede restituir a un atleta que ya tiene una autorización activa.

### Descargar el roster

1. Haz clic en **Descargar roster**.
2. Elige **Word (.docx)** o **PDF (.pdf)**.
3. Haz clic en **Descargar**.

El archivo trae a todos los atletas, activos y retirados, con nombre, deporte, número de estudiante y correo institucional. Guárdalo en un lugar seguro: tiene datos personales.

## Cuentas del staff

Cada persona del equipo tiene su propia cuenta. Nunca compartas una cuenta. Para manejarlas, haz clic en **Cuentas del staff** en el menú.

### Añadir a una persona al equipo

1. Haz clic en **Invitar**.
2. Escribe su nombre completo y su correo.
3. Elige el rol: **Staff** para la recepción, **Administrador** para quien administra.
4. Haz clic en **Enviar invitación**.

La persona recibe un correo para crear su contraseña. Hasta entonces sale como **Invitado**. Si no le llegó, haz clic en **Reenviar invitación**.

### Cambiar el rol

Haz clic en **Cambiar rol**, elige el rol nuevo y haz clic en **Guardar**. No puedes cambiar tu propio rol: pídeselo a otro Administrador.

### Quitar el acceso a una persona

1. Haz clic en **Desactivar** en su fila.
2. Confirma con **Desactivar cuenta**.

La persona ya no puede entrar y su inicio de sesión en el dashboard termina enseguida. La cuenta se queda en la lista como **Desactivado**. Para devolverle el acceso, haz clic en **Reactivar**.

No puedes desactivar tu propia cuenta. Siempre debe quedar al menos un Administrador activo.

## Respaldos

Un respaldo es una copia de todos los datos y fotos de la app. Para manejarlos, haz clic en **Respaldos** en el menú.

La app hace un respaldo sola cada 2 semanas, a las 2:00 AM, y guarda en el servidor las 2 copias más recientes. La pantalla muestra la fecha del próximo respaldo automático y cuántas copias hay en el servidor. La tabla muestra cada copia con su fecha y hora de Puerto Rico; la primera fila es el último respaldo.

Si se pierde el disco del servidor, las copias guardadas solo ahí se pierden con él. Por eso, **cada viernes descarga una copia** con **Descargar** y guárdala en tu computadora, fuera del servidor. Es la única copia que sobrevive si se pierde el servidor.

### Hacer un respaldo ahora

Haz clic en **Respaldar ahora** y espera a que termine.

### Descargar la copia del viernes

1. Haz clic en **Respaldar ahora** y espera a que termine, para que la copia descargada sea de hoy.
2. En la fila de la copia más reciente, haz clic en **Descargar**.
3. Escribe una contraseña dos veces. Esa contraseña cifra el archivo: sin ella nadie puede abrirlo, ni siquiera el equipo que hizo la app.
4. Haz clic en **Descargar copia**.
5. Guarda el archivo en un lugar seguro fuera del servidor.
6. Guarda solo las 2 descargas más recientes. Al guardar una nueva, borra la más vieja.

Guarda la contraseña en un lugar seguro y separado del archivo. Se necesita para restaurar esa copia en otro servidor.

### Restaurar una copia

Restaurar reemplaza **todo** lo que se guardó después de esa copia. Hazlo solo si los datos se dañaron o se borraron por error. No devuelve lo que se quitó a propósito después de esa copia: una cuenta que una persona eliminó sigue eliminada, un acceso que un Administrador revocó sigue revocado, un atleta retirado sigue retirado, un número de autorización que se liberó sigue liberado y los datos que pasaron su plazo de 5 años se borran otra vez.

1. En la fila de la copia, haz clic en **Restaurar**.
2. Escribe `RESTAURAR`.
3. Haz clic en **Restaurar y reemplazar**. No cierres la página.

Al terminar:

- Todas las sesiones se cierran, también la tuya. Inicia sesión otra vez.
- En **Respaldos**, arriba a la derecha sale el aviso **Se restauró la copia del** y la fecha de la copia. Si algo falló, sale **Error al restaurar**.
- Los enlaces para cambiar la contraseña que se enviaron antes dejan de funcionar. Quien lo necesite pide otro con **¿Olvidaste tu contraseña?**
- Las entradas del registro de auditoría posteriores a la copia se guardan en un archivo aparte en el servidor.

## Horarios

El Administrador carga el horario del gimnasio en **Horarios**, en el menú: el horario de la semana, los cierres y los horarios especiales. Sin horario, la app muestra el gimnasio como cerrado. Si el gimnasio no tiene horario de la semana, la instalación carga el horario del semestre, y el Administrador lo cambia en **Horarios**.

En enero el gimnasio abre para todos. En la app, eso solo significa cargar el horario regular de la semana en **Horarios**.

## Registro de auditoría

La app ya anota quién hizo cada uno de estos cambios y cuándo: cambios de rol, cuentas desactivadas, términos, roster, respaldos y restauraciones. Nadie puede editar ni borrar esas entradas. La pantalla para verlas todavía no está en la app.

## Lo que todavía no está en la app

Estas partes llegan en una próxima versión, y este manual se actualizará con sus pasos. Las que salen en el menú todavía no abren:

- **Sincronización de la tienda:** traer las membresías pagadas de la tienda en línea.
- **Cuentas:** dar acceso a mano y revocar un acceso con un motivo, también cuando el Departamento devuelve el dinero de una membresía.
- Liberar un número de autorización que ya se usó en una cuenta.
- **Avisos** e **Información:** los avisos y la información del gimnasio.
- **Registro de auditoría** y **Estadísticas**.

## Si algo falla

### Qué revisar

1. ¿Tu computadora tiene internet? Abre otra página web.
2. ¿La dirección es `https://gimnasiopesas.uprm.edu/staff`?
3. Cierra la pestaña, ábrela otra vez e inicia sesión.
4. Prueba desde otra computadora o desde un teléfono.

Si la app no abre en ningún lado, el servidor tiene un problema. Eso no lo puedes arreglar tú. Hasta que el proyecto se entregue, avisa al equipo de estudiantes. Después de la entrega, avisa a la persona que el Departamento nombre, que tiene acceso de administrador al servidor.

Contacto del equipo: ____

Persona responsable del servidor: ____ Teléfono/correo: ____

La oficina de sistemas de la universidad (CTI) solo atiende la red, el dominio, los puertos web y el correo. Si el problema es de uno de esos, escríbele con el mensaje de abajo.

### Lo que puedes hacer tú

- Pide al personal que use la hoja de papel (ver el [manual del personal](staff.es.md#si-la-app-no-funciona)) y guarda las hojas.
- Si el dashboard abre, descarga una copia en **Respaldos** antes de que alguien toque el servidor.
- Ten a mano la última copia del viernes y su contraseña. La persona responsable del servidor las necesita si hay que montar un servidor nuevo.
- Si una persona del equipo no puede entrar, revisa su cuenta en **Cuentas del staff**: puede estar desactivada o con la invitación pendiente.
- Si ningún Administrador puede entrar, pide a la persona responsable del servidor que cree un Administrador nuevo.

### Mensaje para la oficina de sistemas (CTI)

Para problemas de red, dominio, puertos web o correo, copia este mensaje, complétalo y envíalo:

> Asunto: Falla en la app del Gimnasio de Pesas (gimnasiopesas.uprm.edu)
>
> Saludos:
>
> La app del Gimnasio de Pesas no funciona desde [fecha y hora].
>
> Qué pasa: [por ejemplo: la página no abre / dice un error / no deja iniciar sesión].
>
> Lo que probamos: otra computadora y otro navegador, con el mismo resultado.
>
> Mientras tanto, el gimnasio usa la hoja de papel. Tenemos la copia de respaldo del [fecha del último viernes], cifrada, y su contraseña, si hace falta.
>
> Los pasos para el servidor están en la sección "Production (CTI VM)" del README del proyecto: https://github.com/Th3-Minorities/natatorio-gym-app#production-cti-vm
>
> Gracias,
> [Tu nombre], Departamento de Actividades Atléticas, [teléfono]

Cuando la app vuelva, revisa en **Sesiones activas** que todo cargue y avisa al personal que pueden dejar la hoja de papel. Después el personal, o tú, pasan las hojas a **Entradas manuales** (ver el [manual del personal](staff.es.md#pasar-la-hoja-de-papel-a-la-app)).
