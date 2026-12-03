// Aqui va la funcion de validar correo
function validarCorreo(correo) {
    // Esta expresión regular valida la estructura antes del '@' 
    // y restringe estrictamente los dominios permitidos después del '@'
    const regex = /^[a-zA-Z0-9._%+-]+@(gmail\.com|hotmail\.com|outlook\.com|yahoo\.com)$/i;
    
    return regex.test(correo);
}


// Aqui va la funcion de validar contraseña (12-45 caracteres, mayúscula, minúscula, número y carácter especial)
function validarContrasena(contrasena){
    if (typeof contrasena !== 'string') return false;
    const regex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{12,45}$/;
    return regex.test(contrasena);
}

module.exports = {validarCorreo, validarBoleta, validarContrasena};