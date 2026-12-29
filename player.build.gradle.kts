plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.chaquo.python")
}

android {
    namespace = "com.renpocket.game"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.renpocket.game"
        minSdk = 24
        targetSdk = 34
        versionCode = 12
        versionName = "3.12"

        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
        debug {
            isMinifyEnabled = false
        }
    }

    androidResources {
        noCompress += listOf("png", "jpg", "jpeg", "webp", "gif", "ogg", "mp3", "wav", "m4a", "so", "imy", "mp4", "webm", "ttf", "otf", "woff", "woff2")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

chaquopy {
    defaultConfig {
        version = "3.11"
        buildPython("python3.11")
    }
}

dependencies {
}
