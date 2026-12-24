package com.patarakutere.gamedevagent;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
/** Narrow read-only grant: one verified APK file and no arbitrary paths. */
public class VerifiedApkProvider extends ContentProvider {
 static String authority(android.content.Context c){return c.getPackageName()+".verifiedapk";}
 static final String MIME="application/vnd.android.package-archive";
 @Override public boolean onCreate(){return true;}
 private File file(Uri uri)throws FileNotFoundException{
  if(!authority(getContext()).equals(uri.getAuthority())||uri.getPathSegments().size()!=1||uri.getQuery()!=null||uri.getFragment()!=null)throw new FileNotFoundException();
  String name=uri.getLastPathSegment();if(!NativePolicy.isCacheName(name))throw new FileNotFoundException();
  try{File d=ApkDelivery.directory(getContext());File f=new File(d,name);if(!f.isFile()||!f.getCanonicalFile().getParentFile().equals(d.getCanonicalFile()))throw new FileNotFoundException();return f;}catch(java.io.IOException e){throw new FileNotFoundException();}
 }
 @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{if(!"r".equals(mode))throw new FileNotFoundException();return ParcelFileDescriptor.open(file(uri),ParcelFileDescriptor.MODE_READ_ONLY);}
 @Override public String getType(Uri uri){return MIME;}
 @Override public Cursor query(Uri uri,String[] projection,String selection,String[] selectionArgs,String sortOrder){
  String[] columns=projection==null?new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE}:projection;MatrixCursor result=new MatrixCursor(columns);
  try{File f=file(uri);Object[] row=new Object[columns.length];for(int i=0;i<columns.length;i++){if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))row[i]="Game.apk";else if(OpenableColumns.SIZE.equals(columns[i]))row[i]=f.length();}result.addRow(row);}catch(FileNotFoundException ignored){}return result;
 }
 @Override public Uri insert(Uri uri,ContentValues values){throw new UnsupportedOperationException();}
 @Override public int delete(Uri uri,String selection,String[] selectionArgs){throw new UnsupportedOperationException();}
 @Override public int update(Uri uri,ContentValues values,String selection,String[] selectionArgs){throw new UnsupportedOperationException();}
}
