import {createInterface} from 'node:readline';
let snapshot=0;
createInterface({input:process.stdin}).on('line',line=>{
 const {id,name,args}=JSON.parse(line);
 if(name==='press_key'){process.exit(23);return;}
 const result=name==='get_window_state'?{pid:args.pid,window_id:args.window_id,snapshot_id:'fixture-'+(++snapshot),scope:'window',elements_complete:!args.fixture_incomplete,truncated:!!args.fixture_incomplete,elements:[{element_index:0,element_token:'fixture-token',role:'Edit',label:'Input',value:'AB',enabled:true}]}:name==='scroll'?{route:'fixture-scroll',nativeProof:{moved:true,targetRemainedBackground:true}}:name==='health_report'?{platform:process.platform,engine:'fixture',overall:'ok',checks:[]}
  :name==='describe_window'?{pid:args.pid,started:'fixture-start',path:'/fixture/application',name:'Fixture'}
  :{windows:[]};
 process.stdout.write(JSON.stringify({id,result})+'\n');
});
