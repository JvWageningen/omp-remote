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
        // Release CI passes -PompVersion=<tag without v> so versionCode
        // increases with every release; local builds stay at 0.5.2.
        val releaseVersion = providers.gradleProperty("ompVersion").orNull
        versionName = releaseVersion ?: "0.5.2"
        versionCode = releaseVersion?.let { v ->
            val parts = v.removePrefix("v").substringBefore('-').split('.')
                .mapNotNull { it.toIntOrNull() }
            if (parts.size == 3) parts[0] * 10000 + parts[1] * 100 + parts[2] else 1
        } ?: 1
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
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
    testImplementation("junit:junit:4.13.2")
    // Real org.json for local unit tests; runtime uses the framework class.
    testImplementation("org.json:json:20230618")
}
