import {createInterface} from 'node:readline';
createInterface({input:process.stdin}).on('line',line=>{
 const {id,name,args}=JSON.parse(line);
 if(name==='press_key'){process.exit(23);return;}
 const result=name==='scroll'?{route:'fixture-scroll',nativeProof:{moved:true,targetRemainedBackground:true}}:name==='health_report'?{platform:process.platform,engine:'fixture',overall:'ok',checks:[]}
  :name==='describe_window'?{pid:args.pid,started:'fixture-start',path:'/fixture/application',name:'Fixture'}
  :{windows:[]};
 process.stdout.write(JSON.stringify({id,result})+'\n');
});
