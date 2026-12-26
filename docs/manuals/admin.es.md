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
2. En **Deporte**, abre la lista y marca el deporte del atleta. Puedes marcar más de uno.
3. Escribe el nombre completo, el número de estudiante completo (9 dígitos) y el correo institucional del primer atleta.
4. Haz clic en **Guardar y añadir otro**. Los deportes se quedan marcados y el formulario sigue abierto.
5. Repite el paso 3 y el 4 con cada atleta de ese deporte.
6. Al terminar, haz clic en **Cerrar**.

Si sale **Este número ya está en el roster**, ese número de estudiante ya es de otro atleta. Revisa el número.

El atleta recibe acceso cuando se registra en la app con su número de estudiante. El [manual del usuario](user.es.md#registrarte-como-atleta) explica cómo.

### Pegar roster

Si la lista de un deporte llega en un documento, puedes pegarla completa en vez de añadir a los atletas uno por uno.

1. Haz clic en **Pegar roster**.
2. En **Deporte**, elige el deporte de la lista. Si no está, elige **+ Añadir deporte**, escribe el nombre y haz clic en **Añadir**.
3. Copia las filas de la lista y pégalas en **Pega las filas**. Cada fila lleva el nombre, el número de estudiante (9 dígitos) y el correo institucional, en cualquier orden. Sirve una tabla copiada de Word o filas separadas por comas. La fila de títulos no cuenta.
4. A la derecha, la app muestra lo que pasaría al guardar:
   - **Nuevos**: no están en el roster. Se añaden con ese deporte.
   - **Datos distintos**: ya están en el roster, pero con otro nombre, número o correo, o sin ese deporte. Cada uno muestra el dato de la lista (**Lista:**, o **Se añade:** para el deporte) y el que tiene **En la app:**. Si no quieres cambiar a uno, quítale la marca de **Actualizar**.
   - **Repetidos**: filas con el mismo número o el mismo correo que una fila anterior. Solo cuenta la primera.
   - **Con errores**: filas con un dato que falta o está mal. Salen con su número de fila y el error, y no se guardan. Corrígelas en el texto pegado y la app las revisa otra vez.
5. Abajo, la app dice cuántos atletas se añadirán y cuántos se actualizarán. Haz clic en **Guardar cambios**.

Los atletas que ya están en el roster con los mismos datos no salen en ningún grupo. Al actualizar a un atleta, el deporte de la lista se suma a los que ya tiene: no le quita ninguno. Puedes pegar hasta 500 filas a la vez.

Si sale **El roster cambió mientras revisabas la lista. Revisa las filas otra vez.**, alguien cambió el roster mientras tanto. Revisa los grupos y haz clic en **Guardar cambios** otra vez.

Para volver sin guardar, haz clic en **Roster de atletas**, arriba del título.

### Corregir los datos de un atleta

Haz clic en **Editar** en su fila, cambia los datos y haz clic en **Guardar cambios**.

### Retirar a un atleta

1. Haz clic en **Retirar** en su fila.
2. Confirma con **Retirar atleta**.

Su Gym ID deja de valer en ese momento y no podrá hacer más Check In. Si está dentro, su sesión sigue abierta hasta que se cierre.

Para ver a los retirados, usa el filtro **Retirados**.

### Restituir a un atleta

1. Filtra por **Retirados** y haz clic en **Restituir** en su fila.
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

## Cuentas

En **Cuentas** das o quitas el acceso de una persona. Sirve para socios y atletas que ya tienen cuenta. Para manejarlas, haz clic en **Cuentas** en el menú. La pantalla muestra el término activo.

1. Escribe un nombre o un correo en **Buscar cuenta por nombre o correo**.
2. La cuenta muestra sus **Autorizaciones por término**, con el origen, el estado y **Válida hasta**.

### Dar acceso manual

1. Haz clic en **Dar acceso manual** junto a la cuenta.
2. Elige el término en **Término sin finalizar**.
3. Elige **Estudiante** o **Empleado**.
4. Escribe el **Motivo obligatorio** (mínimo 10 caracteres). Se guarda en el registro de auditoría.
5. Haz clic en **Dar acceso manual**.

El acceso dura hasta el final del término. La persona debe subir la foto de este término desde su teléfono antes del Check In: la cuenta muestra **Foto requerida** hasta entonces. Una cuenta solo puede tener una autorización activa por término. Si el término ya terminó, la app dice **Término finalizado** y puedes hacer clic en **Cambiar término**.

### Revocar un acceso

Hazlo cuando el Departamento devuelve el dinero de una membresía, o cuando el acceso se dio por error.

1. Haz clic en **Revocar** en la fila de la autorización.
2. Escribe el **Motivo obligatorio** (mínimo 10 caracteres).
3. Haz clic en **Confirmar revocación**.

El Gym ID deja de ser válido y la persona no puede hacer otro Check In. La sesión abierta cuenta hasta que termine. La autorización y su historial se conservan, y el número no queda libre. Los reembolsos se hacen en el portal de pago, no en la app.

### Liberar un número de autorización

Úsalo cuando alguien reclamó un número desde la cuenta equivocada. Al liberarlo, la persona correcta puede reclamarlo.

1. Busca la cuenta que reclamó el número y haz clic en **Liberar número** en su autorización activa.
2. En **Liberar número de autorización**, si el número no está escrito, escríbelo en **Número de autorización** y haz clic en **Buscar número**.
3. Revisa la cuenta que lo reclamó.
4. Haz clic en **Liberar autorización** y luego en **Confirmar liberación**.

Solo se eliminan esa autorización y sus fotos. La cuenta, sus otras autorizaciones y su historial se conservan.

## Sincronización de la tienda

**Sincronización de la tienda** trae las membresías pagadas de la tienda en línea. La tienda se sincroniza sola al menos tres veces al día. Para manejarla, haz clic en **Sincronización de la tienda** en el menú.

La pantalla muestra el **Término vigente**, la **Última sincronización** y la **Llave de la tienda**. Haz clic en **Detalles** para ver cuántas membresías creó, actualizó y revocó la última ejecución. Los pedidos que la sincronización omitió (por ejemplo, con la fecha de pago fuera de todos los términos) salen en **Pedidos omitidos**.

### Sincronizar ahora

Haz clic en **Sincronizar ahora** y espera a que termine.

### Registrar un reembolso

Cuando el Departamento ya reembolsó un pedido en la pasarela de pago:

1. En **Membresías**, haz clic en **Marcar reembolso** en la fila del pedido.
2. Revisa el pedido y la persona.
3. Deja o cambia el motivo (mínimo 10 caracteres) y haz clic en **Registrar reembolso**.

Se revoca el acceso y el número no queda libre. El reembolso sale en **Reembolsos registrados**.

### Reemplazar la llave de la tienda

1. Haz clic en **Reemplazar** junto a **Llave de la tienda**.
2. Pega la **Clave del consumidor** y el **Secreto del consumidor** de una llave de solo lectura de WooCommerce.
3. Escribe **Tu contraseña**.
4. Haz clic en **Probar y guardar**. La app prueba la llave con la tienda antes de guardarla.

## Respaldos

Un respaldo es una copia de todos los datos y fotos de la app. Para manejarlos, haz clic en **Respaldos** en el menú.

La app hace un respaldo sola cada 2 semanas, a las 2:00 AM, y guarda en el servidor las 2 copias más recientes. La pantalla muestra la fecha del próximo respaldo automático y cuántas copias hay en el servidor. La tabla muestra cada copia con su fecha y hora de Puerto Rico; la primera fila es el último respaldo.

Si se pierde el disco del servidor, las copias guardadas solo ahí se pierden con él. Por eso, **cada viernes descarga una copia** con **Descargar** y guárdala en tu computadora, fuera del servidor.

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
- En **Respaldos**, arriba a la derecha sale el aviso **Se restauró la copia del** y la fecha de la copia. Si algo falló, sale **Error al restaurar** y los datos quedan como estaban antes de restaurar.
- Si la app no vuelve a abrir, llama a la persona responsable del servidor. No restaures otra copia.
- Los enlaces para cambiar la contraseña que se enviaron antes dejan de funcionar. Quien lo necesite pide otro con **¿Olvidaste tu contraseña?**
- Las entradas del registro de auditoría posteriores a la copia se guardan en un archivo aparte en el servidor.

## Horarios

El Administrador carga el horario del gimnasio en **Horarios**, en el menú: el horario de la semana, los cierres y los horarios especiales. Sin horario, la app muestra el gimnasio como cerrado. Si el gimnasio no tiene horario de la semana, la instalación carga el horario del semestre, y el Administrador lo cambia en **Horarios**.

En enero el gimnasio abre para todos. En la app, eso solo significa cargar el horario regular de la semana en **Horarios**.

### Añadir un horario

1. En el menú, haz clic en **Horarios** y luego en **Añadir horario**.
2. Elige el **Tipo**: **Horario regular**, **Horario especial**, **Cierre** o **Solo atletas**.
3. El horario regular se repite cada semana: elige el **Día**, la **Hora de inicio** y la **Hora de fin**. Los horarios especiales y los cierres tienen fechas: llena **Empieza** y **Termina**. Para **Solo atletas**, elige en **Cuándo aplica** entre **Cada semana** y **En fechas concretas**.
4. Escribe el **Texto en español** (para un cierre, el **Motivo del cierre en español**). El **Texto en inglés** es opcional.
5. Haz clic en **Guardar**.

Un cierre termina las visitas abiertas cuando empieza. Para cambiar o quitar uno, haz clic en **Editar** o **Eliminar** en su fila. Las visitas que un cierre ya terminó siguen terminadas.

## Avisos e información

Los avisos y la información del gimnasio son lo que lee cada cuenta en **Gimnasio**. El staff también los ve en el menú, pero solo el Administrador los cambia.

### Avisos

1. Haz clic en **Avisos** y luego en **Crear aviso**.
2. Escribe el **Texto en español**. El **Texto en inglés** es opcional.
3. Elige **Mostrar desde**. **Mostrar hasta** es opcional: sin esa fecha, el aviso se queda hasta que lo elimines.
4. Haz clic en **Guardar aviso**.

Cada fila muestra su **Estado**: **Visible**, **Programado** o **Finalizado**. Usa **Editar** o **Eliminar** en la fila. No escribas datos personales: todas las cuentas pueden leer un aviso.

### Información

1. Haz clic en **Información**.
2. Haz clic en **Editar** en un tema, o en **Añadir tema** para uno nuevo. Un tema tiene un **Título en español**, un **Título en inglés** (opcional) y su texto.
3. Haz clic en **Guardar**.

Para cambiar el teléfono, el correo y el enlace de la tienda de membresías, haz clic en **Editar contacto y tienda**. El teléfono también se muestra antes de iniciar sesión.

## Máquinas

La guía de máquinas es la lista de máquinas que leen los socios en **Gimnasio**. Haz clic en **Máquinas** en el menú.

1. Haz clic en **Editar máquinas**.
2. Haz clic en **Añadir máquina**, busca, elige las máquinas y haz clic en **Añadir seleccionadas**. Para quitar una, haz clic en **Quitar** en su fila.
3. Haz clic en **Guardar cambios**. Nada cambia hasta que lo hagas.

## Estadísticas

**Estadísticas** muestra las visitas y la ocupación. El staff también la ve.

- Elige el período: **Semestre**, **Año** o **Personalizado** (escribe la **Fecha inicial** y la **Fecha final** y haz clic en **Aplicar**).
- La pantalla muestra las visitas por mes, por día y por hora, la hora pico, el día con más visitas, las visitas por tipo de membresía y por deporte, y la ocupación.
- Para guardar una copia, haz clic en **Descargar este período** y elige **PDF** o **Excel**. Solo los Administradores ven la descarga.

## Registro de auditoría

La app anota quién hizo cada cambio y cuándo: cambios de rol, cuentas desactivadas, términos, roster, respaldos y restauraciones, accesos dados o revocados, números liberados, sincronización de la tienda, horarios, avisos e información. Nadie puede editar ni borrar esas entradas. Para verlas, haz clic en **Registro de auditoría** en el menú.

1. Elige las fechas en **Desde** y **Hasta**, y filtra por **Acción** o por **Cuenta del staff** si lo necesitas.
2. Haz clic en una entrada para ver su **Detalle**: la persona, quién lo hizo, cuándo y el motivo.
3. Para guardar una copia, haz clic en **Exportar** y **Descargar CSV**. El archivo trae las entradas que cumplen los filtros.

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
