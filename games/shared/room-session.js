/* An intentional room entry may move an account's seat to this device.
 * Polling, profile edits and heartbeats never reclaim the seat in the background. */
(function () {
  'use strict';
  const joins={spioniro:'spy_join',draw:'draw_join','stille-post':'tel_join',geo:'geo_room_join'};
  async function join(rpc,game,args){
    if(!joins[game])throw Error('Unbekanntes Spiel.');
    if(!/^(account:|u:)/.test(String(args.p_player_id||'')))return rpc(joins[game],args);
    const account=window.SpioniroAccount;
    // Deferred game scripts may resume before account.autoInit has loaded its
    // cached profile. Credentials are already available; the server verifies
    // both them and the saved player ID atomically, without trusting this cache.
    if(!account?.getUsername?.()||!account.getCode?.())throw Error('Bitte melde dich mit dem Konto an, mit dem du diesem Raum beigetreten bist.');
    return rpc('game_room_enter',{
      p_game:game,p_room_code:args.p_code,p_player_id:args.p_player_id,
      p_player_name:args.p_player_name,p_avatar:args.p_avatar??args.p_emoji??'',
      p_member_token:args.p_member_token,p_username:account.getUsername(),p_account_code:account.getCode()
    });
  }
  window.SpioniroRoomSession={join};
})();
