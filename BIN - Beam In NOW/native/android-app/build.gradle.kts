plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.1.10" apply false
}

// native/build.sh sets BIN_BUILD_ROOT so build output stays on local disk (network shares break Gradle).
System.getenv("BIN_BUILD_ROOT")?.takeIf { it.isNotBlank() }?.let { root ->
    allprojects {
        layout.buildDirectory.set(file("$root/${rootDir.name}/${project.name}"))
    }
}
