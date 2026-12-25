plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "io.github.jvwageningen.ompremote"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.jvwageningen.ompremote"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.5.2"
    }

    buildTypes {
        release {
            // Unsigned by default: sign with your own keystore before
            // distributing (see README.md). Debug builds use the debug
            // keystore and are directly installable.
            isMinifyEnabled = false
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        viewBinding = false
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
