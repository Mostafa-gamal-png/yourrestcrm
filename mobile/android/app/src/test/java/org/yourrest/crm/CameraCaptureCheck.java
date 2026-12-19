package org.yourrest.crm;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

/** Real path isolation plus chooser ownership races; actual camera hardware is not emulated. */
public final class CameraCaptureCheck {
    private static final String CRM="https://crm.yourrest.org/projects";
    private static int checks;
    private static void check(boolean value){checks++;if(!value)throw new AssertionError("Camera check "+checks);}
    private static final class Reply implements FileChooserSession.Reply<String>{
        int calls;String result;
        public void complete(String value){calls++;result=value;}
        void was(String value){check(calls==1&&(value==null?result==null:value.equals(result)));}
    }
    private static void fails(File cache,String name)throws Exception{
        try{CameraFiles.resolve(cache,name);throw new AssertionError("Unsafe camera path accepted");}catch(IOException expected){checks++;}
    }
    public static void main(String[] args)throws Exception{
        check(FileChooserSession.capturesImage(true,new String[]{"image/jpeg,image/png,image/webp"}));
        check(FileChooserSession.capturesImage(true,new String[]{"image/*"}));
        check(FileChooserSession.capturesImage(true,new String[]{" IMAGE/JPEG ","image/png"}));
        check(FileChooserSession.capturesImage(true,new String[]{".jpg"}));
        check(!FileChooserSession.capturesImage(false,new String[]{"image/*"}));
        check(java.util.Arrays.equals(FileChooserSession.imageTypes(new String[]{"image/jpeg,image/png,image/webp"}),new String[]{"image/jpeg","image/png","image/webp"}));
        check(java.util.Arrays.equals(FileChooserSession.imageTypes(new String[]{"image/png"}),new String[]{"image/png"}));
        check(java.util.Arrays.equals(FileChooserSession.imageTypes(new String[]{".jpeg","image/jpeg"}),new String[]{"image/jpeg"}));
        check(FileChooserSession.imageTypes(new String[]{"application/pdf","image/jpeg"})==null);
        check(FileChooserSession.imageTypes(new String[]{".xlsx","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})==null);
        for(String[] values:new String[][]{null,{}, {""},{"*/*"},{"application/pdf"},{"audio/*"},{"image/png"},{"image/jpeg","text/csv"}})
            check(!FileChooserSession.capturesImage(true,values));

        // Camera focus leaves Activity without ending the document: matching success is delivered once.
        FileChooserSession<String> state=new FileChooserSession<>();Reply first=new Reply();
        int a=state.begin(first,CRM,"document-1",false);check(a>113);check(state.matches(a,CRM,"document-1"));
        Reply duplicate=new Reply();check(state.begin(duplicate,CRM,"document-1",false)<0);duplicate.was(null);check(first.calls==0);
        state.finish(a,CRM,"document-1","full-resolution-uri");first.was("full-resolution-uri");
        state.finish(a,CRM,"document-1","late");first.was("full-resolution-uri");

        // Navigation cancels once; a delayed old result cannot populate another form's callback.
        first=new Reply();a=state.begin(first,CRM,"document-1",false);state.cancel();first.was(null);
        Reply second=new Reply();int b=state.begin(second,CRM,"document-2",false);check(a!=b);
        state.finish(a,CRM,"document-1","old-photo");check(second.calls==0);check(state.owns(b));
        state.finish(b,CRM,"document-2","new-photo");second.was("new-photo");
        for(String[] context:new String[][]{{CRM,"different-document"},{"https://evil.test","document-2"},{CRM,""}}){
            second=new Reply();b=state.begin(second,CRM,"document-2",false);
            state.finish(b,context[0],context[1],"bad");second.was(null);
        }
        // Cancelled cameras and blocked prompts always release their callbacks without touching a later input.
        second=new Reply();b=state.begin(second,CRM,"document-2",false);state.finish(b,CRM,"document-2",null);second.was(null);
        for(int blocked=0;blocked<3;blocked++){
            second=new Reply();check(state.begin(second,blocked==1?"https://crm.other-company.example":CRM,blocked==2?"":"document-2",blocked==0)<0);second.was(null);
        }
        first=new Reply();a=state.begin(first,CRM,"document-2",false);
        int last=state.sequence();state.destroy();first.was(null);state.finish(a,CRM,"document-2","late");first.was(null);
        second=new Reply();check(state.begin(second,CRM,"document-3",false)<0);second.was(null);
        state=new FileChooserSession<>();state.restoreSequence(last);second=new Reply();b=state.begin(second,CRM,"document-3",false);check(b>last);
        state.finish(a,CRM,"document-3","old-activity");check(second.calls==0);state.cancel();second.was(null);

        File cache=Files.createTempDirectory("gsco-camera-check-").toFile();
        try{
            File photo=CameraFiles.create(cache),other=CameraFiles.create(cache);check(!photo.equals(other));
            check(CameraFiles.validName(photo.getName()));check(photo.length()==0);check(photo.equals(CameraFiles.resolve(cache,photo.getName())));
            for(String name:new String[]{null,"","../private.db","..%2Fprivate.db",photo.getName()+"/..","/"+photo.getName(),"a.jpg","A".repeat(32)+".jpg",photo.getName()+"?x=1"})fails(cache,name);
            File sensitive=new File(cache,"private.db");Files.writeString(sensitive.toPath(),"private");
            File link=new File(CameraFiles.directory(cache),"a".repeat(32)+".jpg");Files.createSymbolicLink(link.toPath(),sensitive.toPath());fails(cache,link.getName());check(Files.readString(sensitive.toPath()).equals("private"));
            File directory=new File(CameraFiles.directory(cache),"b".repeat(32)+".jpg");check(directory.mkdir());fails(cache,directory.getName());
            check(photo.delete());fails(cache,photo.getName());
            Files.delete(link.toPath());Files.delete(directory.toPath());Files.delete(other.toPath());Files.delete(CameraFiles.directory(cache).toPath());
            Files.createSymbolicLink(new File(cache,CameraFiles.DIRECTORY).toPath(),cache.toPath());
            try{CameraFiles.create(cache);throw new AssertionError("Directory symlink accepted");}catch(IOException expected){checks++;}
        }finally{
            try(var paths=Files.walk(cache.toPath())){paths.sorted(java.util.Comparator.reverseOrder()).forEach(path->{try{Files.deleteIfExists(path);}catch(IOException ignored){}});}
        }
        System.out.println("Camera capture path and callback policy: "+checks+" checks passed (device camera not tested)");
    }
}
