const API_URL = "https://appwebfoodlink.onrender.com/api";
const MODO_DEMO = false;

// Roles
const ROLES_BD = { 1: "Donador", 2: "Receptor", 3: "Voluntario", 4: "Admin" };

async function eliminarUsuario(id) {
    if (!MODO_DEMO) return peticion("/usuarios/" + id, "DELETE");
}

// ==========================================
// GESTIÓN DE SESIÓN (Aislada por pestaña con sessionStorage)
// ==========================================
function guardarSesion(token, usuario) {
    sessionStorage.setItem("fl_token", token);
    sessionStorage.setItem("fl_usuario", JSON.stringify(usuario));
}

function obtenerSesion() {
    const u = sessionStorage.getItem("fl_usuario");
    return u ? JSON.parse(u) : null;
}

function obtenerToken() { 
    return sessionStorage.getItem("fl_token"); 
}

function cerrarSesion() {
    sessionStorage.removeItem("fl_token");
    sessionStorage.removeItem("fl_usuario");
}

// Obtener lotes filtrados por sesión (Admin ve todo, Donador solo los suyos)
async function listarLotesDonador() {
    if (!MODO_DEMO) {
        const sesion = obtenerSesion();
        // Si es Administrador (rol_idrol 4), puede ver todos los registros
        if (sesion && Number(sesion.rol_idrol) === 4) {
            return peticion("/pedidos");
        }
        // Si es Donador, filtramos estrictamente por su ID de usuario
        return sesion ? peticion(`/pedidos?usuarios_idusuarios=${sesion.idusuarios}`) : [];
    }
    return [];
}

async function rechazarUsuario(id) {
    if (!MODO_DEMO) return peticion("/usuarios/" + id + "/rechazar", "POST");
}

async function listarUsuariosPendientes() {
    if (!MODO_DEMO) return peticion("/usuarios/pendientes");
    return [];
}

async function aprobarUsuario(id) {
    if (!MODO_DEMO) return peticion("/usuarios/" + id + "/aprobar", "POST");
}

// Estados del lote / ruta
const ESTADOS = {
    PUBLICADO: "PUBLICADO",
    ACEPTADO: "ACEPTADO",
    ASIGNADO: "ASIGNADO",
    EN_RUTA: "EN_RUTA",
    EN_CONFIRMACION: "EN_CONFIRMACION",
    ENTREGADO: "ENTREGADO",
    RECHAZADO: "RECHAZADO",
    CADUCADO: "CADUCADO"
};

const TIPOS_BD = [
    { idtipos: 1, tipo: "Lácteos y derivados" },
    { idtipos: 2, tipo: "Carnes, pescados y huevos" },
    { idtipos: 3, tipo: "Legumbres, frutos secos y semillas" },
    { idtipos: 4, tipo: "Verduras y hortalizas" },
    { idtipos: 5, tipo: "Frutas" },
    { idtipos: 6, tipo: "Cereales y tubérculos" },
    { idtipos: 7, tipo: "Grasas y aceites" },
    { idtipos: 8, tipo: "Azúcares y dulces"
}];

// Petición genérica con cabecera de autorización
async function peticion(ruta, metodo = "GET", cuerpo = null, esFormData = false) {
    const opciones = { method: metodo, headers: {} };
    const token = obtenerToken();
    if (token) opciones.headers["Authorization"] = "Bearer " + token;
    if (cuerpo) {
        if (esFormData) {
            opciones.body = cuerpo;
        } else {
            opciones.headers["Content-Type"] = "application/json";
            opciones.body = JSON.stringify(cuerpo);
        }
    }
    let resp;
    try {
        resp = await fetch(API_URL + ruta, opciones);
    } catch (e) {
        throw new Error("No se pudo conectar con el servidor. ¿Está encendido el backend?");
    }
    if (resp.status === 204) return {};
    const datos = await resp.json().catch(() => ({}));
    
    if (resp.status === 401 && token && ruta !== "/login") {
        cerrarSesion();
        throw new Error("Tu sesión expiró. Recarga la página e inicia sesión de nuevo.");
    }

    if (!resp.ok) throw new Error(datos.error || datos.mensaje || "Error en el servidor");
    return datos;
}

// Autenticación
async function iniciarSesion(cuenta, contrasena) {
    if (!MODO_DEMO) {
        const r = await peticion("/login", "POST", { cuenta, contrasena });
        guardarSesion(r.token || "token-dummy", r.usuario);
        return r.usuario;
    }
}

// Publicar lote incluyendo automáticamente el ID del usuario en sesión
async function publicarLote(datos, foto) {
    const sesion = obtenerSesion();
    const usuarios_idusuarios = sesion ? sesion.idusuarios : null;

    if (!MODO_DEMO) {
        const fd = new FormData();
        Object.keys(datos).forEach(k => fd.append(k, k === "caducidad" ? new Date(datos[k]).toISOString() : datos[k]));
        
        if (usuarios_idusuarios) {
            fd.append("usuarios_idusuarios", usuarios_idusuarios);
        }
        
        if (foto) fd.append("foto", foto);
        return peticion("/pedidos", "POST", fd, true);
    }
}

async function listarUsuarios(busqueda = "") {
    if (!MODO_DEMO) {
        let url = "/usuarios";
        if (busqueda) url += "?busqueda=" + encodeURIComponent(busqueda);
        return peticion(url);
    }
    return [];
}

// ==========================================
// GESTIÓN DE REGISTRO (Protegido para evitar errores en otras páginas)
// ==========================================
const formRegistro = document.getElementById('form-registro');

if (formRegistro) {
    const mensajeRegistro = document.getElementById('mensaje-registro');
    const btnSubmit = formRegistro.querySelector('button[type="submit"]') || formRegistro.querySelector('button');

    formRegistro.addEventListener('submit', async (e) => {
        e.preventDefault(); 

        const rol = document.getElementById('registro-rol').value;
        const nombre = document.getElementById('registro-nombre').value;
        const correo = document.getElementById('registro-correo').value;
        const cuenta = document.getElementById('registro-cuenta').value;
        const contrasena = document.getElementById('registro-contrasena').value;
        const confirmar = document.getElementById('registro-confirmar').value;

        // Validación local del correo usando expresiones regulares
        const regexCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!regexCorreo.test(correo.trim())) {
            if (mensajeRegistro) {
                mensajeRegistro.style.color = 'red';
                mensajeRegistro.textContent = 'Por favor, ingresa un correo electrónico válido.';
            }
            return;
        }

        if (contrasena !== confirmar) {
            if (mensajeRegistro) {
                mensajeRegistro.style.color = 'red';
                mensajeRegistro.textContent = 'Las contraseñas no coinciden.';
            }
            return; 
        }

        // Deshabilitar el botón para evitar múltiples clics
        if (btnSubmit) {
            btnSubmit.disabled = true;
            btnSubmit.style.opacity = '0.6';
            btnSubmit.style.cursor = 'not-allowed';
            btnSubmit.textContent = 'Registrando...';
        }

        try {
            // Usamos la función general "peticion" que ya toma la API_URL de Render
            const resultado = await peticion("/registro", "POST", { rol, nombre, correo, cuenta, contrasena });

            if (mensajeRegistro) {
                mensajeRegistro.style.color = 'green';
                mensajeRegistro.textContent = resultado.mensaje || 'Registro exitoso.'; 
            }
            formRegistro.reset(); 

            // Redirigir al inicio de sesión después de 2 segundos
            setTimeout(() => {
                window.location.href = './iniciosesion.html';
            }, 2000);

        } catch (error) {
            console.error('Error de registro:', error);
            if (mensajeRegistro) {
                mensajeRegistro.style.color = 'red';
                mensajeRegistro.textContent = error.message || 'No se pudo registrar.';
            }
            rehabilitarBoton(btnSubmit);
        }
    });
}

function rehabilitarBoton(btnSubmit) {
    if (btnSubmit) {
        btnSubmit.disabled = false;
        btnSubmit.style.opacity = '1';
        btnSubmit.style.cursor = 'pointer';
        btnSubmit.textContent = 'Registrarse';
    }
}

// ==========================================
// CÍRCULO DE INICIALES Y MENÚ DE PERFIL
// ==========================================
function inicializarAvatarUsuario() {
    const usuarioActivo = obtenerSesion();
    const menuPanel = document.getElementById('menu-panel');
    
    if (!usuarioActivo || !menuPanel) return;

    // 1. Ocultar o quitar el texto y botón viejo de cerrar sesión
    const spanUsuario = document.getElementById('texto-usuario');
    if (spanUsuario) spanUsuario.style.display = 'none';

    const btnCerrarAntiguo = document.getElementById('btn-cerrar-sesion');
    if (btnCerrarAntiguo && btnCerrarAntiguo.parentElement) {
        btnCerrarAntiguo.parentElement.remove();
    } else if (btnCerrarAntiguo) {
        btnCerrarAntiguo.remove();
    }

    // 2. Sacar las iniciales del nombre (ej. "Juan Pérez" -> "JP")
    const partesNombre = usuarioActivo.nombre.trim().split(' ');
    let iniciales = partesNombre[0].charAt(0).toUpperCase();
    if (partesNombre.length > 1) {
        iniciales += partesNombre[1].charAt(0).toUpperCase();
    } else if (partesNombre[0].length > 1) {
        iniciales += partesNombre[0].charAt(1).toUpperCase();
    }

    // 3. Elegir un color de fondo basado en el nombre
    const coloresFondo = ['#5c3a40', '#d9534f', '#28a745', '#0275d8', '#f0ad4e', '#6f42c1', '#e83e8c'];
    const colorAvatar = coloresFondo[usuarioActivo.nombre.length % coloresFondo.length];

    // 4. Crear el círculo y la tarjeta flotante de perfil
    const contenedorAvatar = document.createElement('div');
    contenedorAvatar.style.cssText = 'position: relative; display: inline-block;';
    contenedorAvatar.innerHTML = `
        <div id="btn-avatar-global" style="width: 42px; height: 42px; border-radius: 50%; background-color: ${colorAvatar}; color: white; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 1rem; cursor: pointer; user-select: none; box-shadow: 0 2px 4px rgba(0,0,0,0.2);">
            ${iniciales}
        </div>
        <div id="modal-perfil-flotante" style="display: none; position: absolute; right: 0; top: 52px; background: var(--bg-card, #fff); border: 1px solid var(--border-sol, #e0e0e0); border-radius: 10px; padding: 20px; width: 280px; text-align: center; box-shadow: 0 6px 16px rgba(0,0,0,0.25); z-index: 3000;">
            <div style="width: 70px; height: 70px; border-radius: 50%; background-color: ${colorAvatar}; color: white; display: flex; align-items: center; justify-content: center; font-weight: bold; font-size: 1.5rem; margin: 0 auto 12px auto;">
                ${iniciales}
            </div>
            <h4 style="margin: 0 0 4px 0; color: var(--text-main, #5c3a40); font-size: 1.1rem;">${usuarioActivo.nombre}</h4>
            <p style="margin: 0 0 12px 0; color: #888; font-size: 0.85rem;">@${usuarioActivo.cuenta}</p>
            <div style="border-top: 1px solid #eee; padding-top: 10px; margin-bottom: 15px; text-align: left; font-size: 0.9rem;">
                <p style="margin: 4px 0;"><strong>Cuenta:</strong> ${usuarioActivo.cuenta}</p>
                <p style="margin: 4px 0;"><strong>Correo:</strong> ${usuarioActivo.correo || 'No disponible'}</p>
            </div>
            <button type="button" id="btn-cerrar-sesion-avatar" style="width: 100%; padding: 8px; background: #dc3545; color: white; border: none; border-radius: 6px; cursor: pointer; font-weight: bold; font-size: 0.9rem;">Cerrar sesión</button>
        </div>
    `;

    menuPanel.appendChild(contenedorAvatar);

    // 5. Hacer que aparezca o desaparezca al hacer clic
    const btnAvatar = document.getElementById('btn-avatar-global');
    const modalPerfil = document.getElementById('modal-perfil-flotante');

    btnAvatar.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = modalPerfil.style.display === 'flex';
        modalPerfil.style.display = isOpen ? 'none' : 'flex';
        modalPerfil.style.flexDirection = 'column';
    });

    document.addEventListener('click', (e) => {
        if (!contenedorAvatar.contains(e.target)) {
            modalPerfil.style.display = 'none';
        }
    });

    // 6. Botón de cerrar sesión dentro del menú flotante
    document.getElementById('btn-cerrar-sesion-avatar').addEventListener('click', () => {
        cerrarSesion();
        window.location.href = './iniciosesion.html';
    });
}