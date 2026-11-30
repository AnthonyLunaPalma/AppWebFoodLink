const path = require('path');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const { createClient } = require('@supabase/supabase-js');

// Configuración de Supabase (reemplaza con tus credenciales o usa tus variables de entorno)
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

// Cargar el archivo .proto
const PROTO_PATH = path.join(__dirname, 'proto', 'foodlink.proto');
const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true
});
const foodlinkProto = grpc.loadPackageDefinition(packageDefinition).foodlink;

// Implementación de los métodos remotos
async function obtenerEstadisticasDashboard(call, callback) {
    try {
        const { data: pedidos, error } = await supabase.from('pedidos').select('peso');
        if (error) throw error;

        let totalKilos = pedidos.reduce((acc, p) => acc + (parseFloat(p.peso) || 0), 0);
        
        callback(null, {
            kg_rescatados: totalKilos,
            raciones: totalKilos * 5,
            alimentos_vencidos_evitados: pedidos.length
        });
    } catch (err) {
        callback({
            code: grpc.status.INTERNAL,
            details: err.message
        });
    }
}

async function consultarLotesDisponibles(call, callback) {
    try {
        const { data: pedidos, error } = await supabase
            .from('pedidos')
            .select('idpedidos, descripcion, peso, evaluador')
            .eq('status_idstatus', 1)
            .limit(15);

        if (error) throw error;

        callback(null, { lotes: pedidos });
    } catch (err) {
        callback({
            code: grpc.status.INTERNAL,
            details: err.message
        });
    }
}

// Iniciar servidor gRPC
function iniciarServidorGrpc() {
    const server = new grpc.Server();
    server.addService(foodlinkProto.FoodLinkService.service, {
        ObtenerEstadisticasDashboard: obtenerEstadisticasDashboard,
        ConsultarLotesDisponibles: consultarLotesDisponibles
    });

    const PORT_GRPC = '8080';
    server.bindAsync(`0.0.0.0:${PORT_GRPC}`, grpc.ServerCredentials.createInsecure(), () => {
        console.log(`🚀 Servidor gRPC corriendo en el puerto ${PORT_GRPC}`);
    });
}

module.exports = { iniciarServidorGrpc };