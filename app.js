const express = require('express');
const cors = require('cors');
const multer = require('multer');
const upload = multer();

const supabase = require('./DB/DB_supabaseClient');
const { crear, buscarPorCuentaConHash, listar, listarPendientes, aprobar, rechazar, eliminar } = require('./Modelo/usuarios');
const { crearLote, eliminarLote } = require('./Modelo/pedidos');
const { crearReporte, listarReportes, eliminarReporte } = require('./Modelo/reportes_lotes');
const { validarCorreo } = require('./src/validaciones');
const { validarContrasena } = require('./src/validaciones');

const app = express();
app.use(express.json());
app.use(cors());

// Obtener lotes aceptados para evaluar (sin alterar la estructura de la BD)
app.get('/api/receptor/evaluaciones', async (req, res) => {
    try {
        const { receptor_id } = req.query;
        if (!receptor_id) return res.status(400).json({ error: 'Falta receptor_id' });

        const { data: pedidos, error: errPedidos } = await supabase
            .from('pedidos')
            .select(`
                idpedidos,
                descripcion,
                usuarios_idusuarios,
                receptor_idusuarios,
                status_idstatus,
                donador:usuarios_idusuarios ( idusuarios, nombre, cuenta, reputacion )
            `)
            .eq('status_idstatus', 2)
            .eq('receptor_idusuarios', receptor_id);

        if (errPedidos) throw new Error(errPedidos.message);

        const pedidoIds = pedidos.map(p => p.idpedidos);
        let enviosMap = {};
        if (pedidoIds.length > 0) {
            const { data: envios, error: errEnvios } = await supabase
                .from('envio')
                .select(`
                    idpedidos,
                    usuarios_idusuarios,
                    voluntario:usuarios_idusuarios ( idusuarios, nombre, cuenta, reputacion )
                `)
                .in('idpedidos', pedidoIds);

            if (!errEnvios && envios) {
                envios.forEach(e => {
                    enviosMap[e.idpedidos] = e.voluntario;
                });
            }
        }

        const resultado = pedidos.map(p => ({
            idpedidos: p.idpedidos,
            descripcion: p.descripcion,
            donador: p.donador,
            voluntario: enviosMap[p.idpedidos] || null
        }));

        res.json(resultado);
    } catch (error) {
        console.error('Error al obtener datos de evaluación:', error);
        res.status(500).json({ error: 'Error al obtener datos para evaluar.' });
    }
});

// Registrar evaluación y actualizar únicamente la reputación del usuario
app.post('/api/evaluar', async (req, res) => {
    try {
        const { evaluado_id, estrellas } = req.body;

        if (!evaluado_id || !estrellas) {
            return res.status(400).json({ error: 'Faltan datos obligatorios para la evaluación.' });
        }

        const { data: usuarioActual, error: errGet } = await supabase
            .from('usuarios')
            .select('reputacion')
            .eq('idusuarios', evaluado_id)
            .single();

        if (errGet) throw new Error(errGet.message);

        const reputacionActual = usuarioActual.reputacion ? Number(usuarioActual.reputacion) : 5.0;
        const nuevaEstrella = Number(estrellas);
        const nuevoPromedio = Number(((reputacionActual + nuevaEstrella) / 2).toFixed(2));

        const { error: errUpdate } = await supabase
            .from('usuarios')
            .update({ reputacion: nuevoPromedio })
            .eq('idusuarios', evaluado_id);

        if (errUpdate) throw new Error(errUpdate.message);

        res.json({ mensaje: '¡Evaluación guardada con éxito!', promedio: nuevoPromedio });
    } catch (error) {
        console.error('Error al registrar evaluación:', error);
        res.status(500).json({ error: 'Error en el servidor al registrar la evaluación.' });
    }
});

// Obtener envíos/rutas asignadas por usuario voluntario
app.get('/api/envios', async (req, res) => {
    try {
        const { usuarios_idusuarios } = req.query;

        let query = supabase
            .from('envio')
            .select('*');

        if (usuarios_idusuarios) {
            query = query.eq('usuarios_idusuarios', usuarios_idusuarios);
        }

        const { data, error } = await query;
        if (error) throw new Error(error.message);

        res.json(data || []);
    } catch (error) {
        console.error('Error al obtener los envíos:', error);
        res.status(500).json({ error: 'Error al obtener los envíos del voluntario.' });
    }
});

// ==========================================
// RUTAS DE REPORTES DE LOTES
// ==========================================

app.post('/api/reportes-lotes', async (req, res) => {
    try {
        const { pedidos_idpedidos, usuarios_idusuarios, motivo } = req.body;
        if (!pedidos_idpedidos || !usuarios_idusuarios || !motivo) {
            return res.status(400).json({ error: 'Faltan datos obligatorios para el reporte.' });
        }
        const nuevoReporte = await crearReporte({ pedidos_idpedidos, usuarios_idusuarios, motivo });
        res.status(201).json({ mensaje: '¡Lote reportado con éxito!', reporte: nuevoReporte });
    } catch (error) {
        console.error('Error al registrar reporte:', error);
        res.status(500).json({ error: 'Error en el servidor al registrar el reporte.' });
    }
});

app.get('/api/reportes-lotes', async (req, res) => {
    try {
        const reportes = await listarReportes();
        res.json(reportes);
    } catch (error) {
        console.error('Error al obtener reportes:', error);
        res.status(500).json({ error: 'Error al obtener los reportes de lotes.' });
    }
});

app.delete('/api/reportes-lotes/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const exito = await eliminarReporte(id);
        if (!exito) return res.status(404).json({ error: 'Reporte no encontrado.' });
        res.json({ mensaje: '¡Reporte descartado con éxito!' });
    } catch (error) {
        console.error('Error al eliminar reporte:', error);
        res.status(500).json({ error: 'Error al eliminar el reporte.' });
    }
});

// ==========================================
// RUTA DE ESTADÍSTICAS DEL DASHBOARD
// ==========================================
app.get('/api/dashboard/stats', async (req, res) => {
    try {
        const { data: pedidos, error } = await supabase
            .from('pedidos')
            .select('peso, status_idstatus');

        if (error) throw new Error(error.message);

        let kgRescatados = 0;
        if (pedidos && pedidos.length > 0) {
            // Sumamos el peso de todos los lotes registrados
            kgRescatados = pedidos.reduce((total, p) => total + (Number(p.peso) || 0), 0);
        }

        // Cálculo estimado (puedes ajustarlo según la lógica de tu negocio)
        const racionesEquivalentes = Math.round(kgRescatados * 2); // Ejemplo: 1 kg = 2 raciones
        const alimentosEvitados = pedidos ? pedidos.length : 0;

        res.json({
            kgRescatados: Number(kgRescatados.toFixed(2)),
            racionesEquivalentes,
            alimentosEvitados
        });
    } catch (error) {
        console.error('Error al obtener estadísticas del dashboard:', error);
        res.status(500).json({ error: 'Error al calcular las estadísticas del dashboard.' });
    }
});

// ==========================================
// RUTAS DE PEDIDOS / LOTES
// ==========================================

app.get('/api/pedidos', async (req, res) => {
    try {
        const { usuarios_idusuarios, fecha } = req.query;

        let query = supabase
            .from('pedidos')
            .select(`
                idpedidos, 
                descripcion, 
                caducidad, 
                evaluador, 
                peso, 
                direccion_salida, 
                status_idstatus, 
                tipos_idtipos, 
                usuarios_idusuarios,
                receptor_idusuarios,
                usuarios:usuarios_idusuarios ( cuenta )
            `);

        if (usuarios_idusuarios) {
            query = query.eq('usuarios_idusuarios', usuarios_idusuarios);
        }

        if (fecha && fecha.trim() !== '') {
            const f = fecha.trim();
            query = query
                .gte('caducidad', `${f}T00:00:00`)
                .lte('caducidad', `${f}T23:59:59`);
        }

        query = query.order('idpedidos', { ascending: false });

        const { data, error } = await query;

        if (error) {
            throw new Error(error.message);
        }

        const rows = data.map(p => ({
            ...p,
            cuenta_usuario: p.usuarios ? p.usuarios.cuenta : 'Desconocida'
        }));

        res.json(rows);
    } catch (error) {
        console.error('Error al obtener los pedidos:', error);
        res.status(500).json({ error: 'Error al obtener los lotes.' });
    }
});

app.post('/api/pedidos', upload.single('foto'), async (req, res) => {
    try {
        const { descripcion, caducidad, evaluador, tipo, tipos_idtipos, pesoKg, direccionSalida, usuarios_idusuarios } = req.body;

        const idUsuarioLimpio = parseInt(usuarios_idusuarios, 10);
        
        if (!descripcion || !caducidad || !evaluador || (!tipo && !tipos_idtipos) || !pesoKg || !direccionSalida || isNaN(idUsuarioLimpio)) {
            return res.status(400).json({ error: 'Faltan campos obligatorios o el ID de usuario es inválido (NaN).' });
        }

        let idTipoFinal = tipos_idtipos ? Number(tipos_idtipos) : 1;
        if (tipo && !tipos_idtipos) {
            const mapaTipos = {
                'Lácteos y derivados': 1, 'Carnes, pescados y huevos': 2,
                'Legumbres, frutos secos y semillas': 3, 'Verduras y hortalizas': 4,
                'Frutas': 5, 'Cereales y tuberculos': 6,
                'Grasas y aceites': 7, 'Azucar, sal, condimentos y dulces': 8
            };
            idTipoFinal = mapaTipos[tipo] || 1;
        }

        const nuevoLote = await crearLote({
            descripcion,
            caducidad,
            evaluador,
            tipos_idtipos: idTipoFinal,
            peso: parseFloat(pesoKg),
            direccion_salida: direccionSalida,
            usuarios_idusuarios: idUsuarioLimpio
        });

        res.status(201).json({
            mensaje: '¡Lote publicado con éxito!',
            lote: nuevoLote
        });

    } catch (error) {
        console.error('Error al guardar el lote:', error);
        res.status(500).json({ error: 'Error en el servidor al registrar el lote.' });
    }
});

app.delete('/api/pedidos/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const exito = await eliminarLote(id);
        if (!exito) {
            return res.status(404).json({ error: 'Lote no encontrado.' });
        }
        res.json({ mensaje: '¡Lote eliminado con éxito!' });
    } catch (error) {
        console.error('Error al eliminar lote:', error);
        res.status(500).json({ error: 'Error al eliminar el lote.' });
    }
});

app.post('/api/pedidos/:id/aceptar', async (req, res) => {
    try {
        const { id } = req.params;
        const { usuarios_idusuarios } = req.body;

        const { data: loteActual, error: errorBusqueda } = await supabase
            .from('pedidos')
            .select('status_idstatus')
            .eq('idpedidos', id)
            .single();

        if (errorBusqueda || !loteActual) {
            return res.status(404).json({ error: 'Lote no encontrado.' });
        }

        if (Number(loteActual.status_idstatus) !== 1) {
            return res.status(400).json({ error: 'Lo sentimos, este lote ya ha sido aceptado por otro receptor.' });
        }

        const { data, error } = await supabase
            .from('pedidos')
            .update({ 
                status_idstatus: 2, 
                receptor_idusuarios: usuarios_idusuarios 
            })
            .eq('idpedidos', id)
            .select();

        if (error) throw new Error(error.message);
        res.json({ mensaje: '¡Lote aceptado con éxito!', lote: data[0] });
    } catch (error) {
        console.error('Error al aceptar lote:', error);
        res.status(500).json({ error: 'Error en el servidor al aceptar el lote.' });
    }
});

app.post('/api/pedidos/:id/cancelar', async (req, res) => {
    try {
        const { id } = req.params;

        const { data, error } = await supabase
            .from('pedidos')
            .update({ 
                status_idstatus: 1, 
                receptor_idusuarios: null 
            })
            .eq('idpedidos', id)
            .select();

        if (error) throw new Error(error.message);
        res.json({ mensaje: '¡Lote cancelado con éxito!', lote: data[0] });
    } catch (error) {
        console.error('Error al cancelar lote:', error);
        res.status(500).json({ error: 'Error en el servidor al cancelar el lote.' });
    }
});

// ==========================================
// RUTAS DE USUARIOS Y AUTENTICACIÓN
// ==========================================

app.post('/api/registro', upload.single('documentos'), async (req, res) => {
    try {
        const { rol, nombre, correo, cuenta, contrasena } = req.body;
        const archivo = req.file;

        if (!rol || !nombre || !correo || !cuenta || !contrasena) {
            return res.status(400).json({ error: 'Faltan campos obligatorios.' });
        }

        if (!validarCorreo(correo)) {
            return res.status(400).json({ error: 'El formato del correo electrónico no es válido.' });
        }

        // Validación de la contraseña (12-45 caracteres, mayúscula, minúscula, número y carácter especial)
        if (!validarContrasena(contrasena)) {
            return res.status(400).json({ 
                error: 'La contraseña debe tener entre 12 y 45 caracteres, e incluir al menos una mayúscula, una minúscula, un número y un carácter especial.' 
            });
        }

        // ==========================================
        // Verificar si el nombre de cuenta ya existe
        // ==========================================
        const { data: cuentaExistente, error: errVerificacion } = await supabase
            .from('usuarios')
            .select('idusuarios')
            .eq('cuenta', cuenta)
            .maybeSingle();

        if (errVerificacion) {
            console.error('Error al verificar la cuenta:', errVerificacion.message);
            return res.status(500).json({ error: 'Error en el servidor al verificar el usuario.' });
        }

        if (cuentaExistente) {
            return res.status(400).json({ error: 'El nombre de cuenta ya está en uso. Por favor, elige otro.' });
        }
        // ==========================================

        let documentoUrl = null;

        if (archivo) {
            const nombreArchivoUnico = `${Date.now()}_${archivo.originalname}`;
            
            const { data: storageData, error: storageError } = await supabase.storage
                .from('documentos-usuarios')
                .upload(nombreArchivoUnico, archivo.buffer, {
                    contentType: archivo.mimetype,
                    upsert: false
                });

            if (storageError) {
                console.error('Error al subir archivo a Storage:', storageError.message);
                return res.status(500).json({ error: 'Error al subir el documento oficial.' });
            }

            const { data: publicUrlData } = supabase.storage
                .from('documentos-usuarios')
                .getPublicUrl(nombreArchivoUnico);

            documentoUrl = publicUrlData.publicUrl;
        }

        let rol_idrol = 1;
        if (rol === 'Donador') rol_idrol = 1;
        else if (rol === 'Receptor') rol_idrol = 2;
        else if (rol === 'Voluntario') rol_idrol = 3;

        const nuevoUsuario = await crear({ 
            nombre, 
            correo, 
            cuenta, 
            contrasena, 
            rol_idrol, 
            documento_url: documentoUrl 
        });

        res.status(201).json({ 
            mensaje: '¡Cuenta registrada con éxito!', 
            usuario: nuevoUsuario 
        });

    } catch (error) {
        console.error('Error al registrar usuario:', error);

        // Interceptar la restricción de llave única de la base de datos
        if (error.code === '23505' || (error.message && error.message.includes('usuarios_cuenta_key'))) {
            return res.status(400).json({ error: 'El nombre de cuenta ya está en uso. Por favor, elige otro.' });
        }

        res.status(500).json({ error: 'Hubo un error en el servidor al registrar el usuario.' });
    }
});

app.get('/api/usuarios', async (req, res) => {
    try {
        const { busqueda } = req.query;
        const usuarios = await listar(busqueda);
        res.json(usuarios);
    } catch (error) {
        console.error('Error al obtener los usuarios:', error);
        res.status(500).json({ error: 'Error al obtener los usuarios.' });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { cuenta, contrasena } = req.body;

        if (!cuenta || !contrasena) {
            return res.status(400).json({ error: 'Faltan la cuenta y la contraseña.' });
        }

        const usuario = await buscarPorCuentaConHash(cuenta);

        if (!usuario || usuario.contrasena !== contrasena) {
            return res.status(401).json({ error: 'Credenciales incorrectas.' });
        }

        if (Number(usuario.estado_idestado) !== 1) {
            return res.status(403).json({ error: 'El administrador todavía no los acepta.' });
        }

        res.json({
            mensaje: '¡Inicio de sesión exitoso!',
            usuario: {
                idusuarios: usuario.idusuarios,
                nombre: usuario.nombre,
                cuenta: usuario.cuenta,
                correo: usuario.correo,
                rol_idrol: usuario.rol_idrol,
                estado_idestado: usuario.estado_idestado
            }
        });
    } catch (error) {
        console.error('Error al iniciar sesión:', error);
        res.status(500).json({ error: 'Error en el servidor al iniciar sesión.' });
    }
});

app.delete('/api/usuarios/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const exito = await eliminar(id);
        if (!exito) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        res.json({ mensaje: '¡Usuario eliminado con éxito!' });
    } catch (error) {
        console.error('Error al eliminar usuario:', error);
        res.status(500).json({ error: 'Error al eliminar el usuario.' });
    }
});

app.get('/api/usuarios/pendientes', async (req, res) => {
    try {
        const pendientes = await listarPendientes();
        res.json(pendientes);
    } catch (error) {
        console.error('Error al obtener pendientes:', error);
        res.status(500).json({ error: 'Error al obtener usuarios pendientes.' });
    }
});

app.post('/api/usuarios/:id/aprobar', async (req, res) => {
    try {
        const { id } = req.params;
        const exito = await aprobar(id);
        if (!exito) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }
        res.json({ mensaje: '¡Usuario aprobado con éxito!' });
    } catch (error) {
        console.error('Error al aprobar usuario:', error);
        res.status(500).json({ error: 'Error al aprobar el usuario.' });
    }
});

app.post('/api/usuarios/:id/rechazar', async (req, res) => {
    try {
        const { id } = req.params;
        const exito = await rechazar(id);
        if (!exito) {
            return res.status(404).json({ error: 'Solicitud no encontrada.' });
        }
        res.json({ mensaje: '¡Solicitud rechazada con éxito!' });
    } catch (error) {
        console.error('Error al rechazar usuario:', error);
        res.status(500).json({ error: 'Error al rechazar la solicitud.' });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Servidor corriendo en el puerto ${PORT}`);
});