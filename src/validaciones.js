//Aqui va la funcion de validar correo
function validarCorreo(correo) {
    // Esta expresión regular valida la estructura antes del '@' 
    // y restringe estrictamente los dominios permitidos después del '@'
    const regex = /^[a-zA-Z0-9._%+-]+@(gmail\.com|hotmail\.com|outlook\.com|yahoo\.com)$/i;
    
    return regex.test(correo);
}

//Aqui va la funcion de validar boleta
function validarBoleta(boleta){
    if (typeof boleta !== 'string') return false;
    return /^\d{10}$/.test(boleta.trim());
}

//Aqui va la funcion de validar contraseña
function validarContrasena(contrasena){
    if (typeof contrasena !== 'string') return false;
    return contrasena.length >= 8;
}

module.exports = {validarCorreo, validarBoleta, validarContrasena};