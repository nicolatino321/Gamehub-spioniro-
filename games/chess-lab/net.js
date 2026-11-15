// Dev copy: no production rooms are created or joined.
window.ChessNet=(function(){
const unavailable=async()=>{throw Error('Das Schach-Labor bietet lokale Partien und Bots. Online-Partien bleiben im normalen Schachspiel.');};
return{init:()=>null,available:()=>false,createRoom:unavailable,joinRoom:unavailable,leaveRoom:async()=>{},pushState:unavailable,heartbeat:async()=>{},fetchRoom:async()=>null,listPublic:async()=>[],subscribeRoom:()=>()=>{}};
})();
