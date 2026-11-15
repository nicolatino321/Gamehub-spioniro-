// Copy appearance/time preferences once, then keep all Lab changes separate.
(function(){
  for(const key of ['chessTimeMin','chessIncSec','chessBotPick','chessBoard','chessPieces','chessMoveHistoryVisible','spyMode','spyFamily','spyTheme']){
    try{if(localStorage.getItem('lab:'+key)===null){const original=localStorage.getItem(key);if(original!==null)localStorage.setItem('lab:'+key,original);}}catch(_){}
  }
})();
