package org.yourrest.crm;

import java.io.File;
import java.io.IOException;
import java.util.UUID;

/** Only random JPEGs in this dedicated cache directory are eligible for camera URI sharing. */
final class CameraFiles {
    static final String DIRECTORY = "project-camera";
    static boolean validName(String name) { return name != null && name.matches("[0-9a-f]{32}\\.jpg"); }
    static File directory(File cache) throws IOException {
        File root = new File(cache.getCanonicalFile(), DIRECTORY);
        if (!root.getCanonicalFile().equals(root.getAbsoluteFile())) throw new IOException("Invalid camera directory");
        if (!root.isDirectory() && !root.mkdirs()) throw new IOException("Camera directory unavailable");
        return root;
    }
    static File resolve(File cache, String name) throws IOException {
        if (!validName(name)) throw new IOException("Invalid camera filename");
        File root = directory(cache), file = new File(root, name);
        if (!file.getCanonicalFile().equals(file.getAbsoluteFile()) || !root.equals(file.getCanonicalFile().getParentFile())) throw new IOException("Invalid camera path");
        if (!file.isFile()) throw new IOException("Camera file unavailable");
        return file;
    }
    static File create(File cache) throws IOException {
        File root = directory(cache);
        for (int attempt = 0; attempt < 3; attempt++) {
            File file = new File(root, UUID.randomUUID().toString().replace("-", "") + ".jpg");
            if (file.createNewFile()) return resolve(cache, file.getName());
        }
        throw new IOException("Camera file unavailable");
    }
}
