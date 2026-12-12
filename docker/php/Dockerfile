FROM composer:2.8.12@sha256:5248900ab8b5f7f880c2d62180e40960cd87f60149ec9a1abfd62ac72a02577c AS composer

FROM php:8.3.37-fpm-bookworm@sha256:ad13a726ec26a35fef5a1a0e0002ebf37dae4f2a9c51f9744ebc046581e1f7c3

# git lets Composer fall back to cloning a package when GitHub fails to serve its zip.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libpq-dev libpq5 libfcgi-bin unzip git \
    && docker-php-ext-install pdo_pgsql \
    && apt-get purge -y --auto-remove libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# Imagick converts registration photos (JPEG, PNG, HEIC) to small JPEGs without location data (REQ-NF-24).
RUN apt-get update \
    && apt-get install -y --no-install-recommends $PHPIZE_DEPS libmagickwand-dev libheif1 \
    && pecl install imagick-3.8.1 \
    && docker-php-ext-enable imagick \
    && rm -rf /var/lib/apt/lists/* /tmp/pear
# Only the coders the photos need (JPEG, PNG, HEIC/HEIF); every other format is refused before it is parsed.
COPY policy.xml /etc/ImageMagick-6/policy.xml

# zip and gd for PhpWord, which writes the Word roster download (REQ-F-100): a .docx is a zip file, and
# PhpWord 1.4, the first with a fixed phpoffice/math (CVE-2025-48882), needs gd.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libzip-dev libzip4 libpng-dev libpng16-16 \
    && docker-php-ext-install zip gd \
    && rm -rf /var/lib/apt/lists/*
# No purge of the -dev packages here: libpng-dev also holds up Imagick's libraries from the step above.

# pg_dump and pg_restore for A-16 backups (#86), from the PostgreSQL apt repository: they must be the server's
# version (17), and Debian bookworm ships 15.
RUN install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-17 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=composer /usr/bin/composer /usr/bin/composer

# PHP errors go to the container logs, never to the client: production settings, plus ours.
RUN cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY app.ini "$PHP_INI_DIR/conf.d/zz-app.ini"
# OPcache checks the PHP files for changes unless the entrypoint says production (app.ini).
ENV PHP_OPCACHE_VALIDATE_TIMESTAMPS=1
COPY pool.conf /usr/local/etc/php-fpm.d/zz-pool.conf
COPY entrypoint.sh /usr/local/bin/app-entrypoint
ENTRYPOINT ["sh", "/usr/local/bin/app-entrypoint"]
CMD ["php-fpm"]

# The containers run as www-data, which cannot write to its home folder. Composer keeps its cache here.
ENV COMPOSER_HOME=/tmp/composer
# Same for tools that save settings in the home folder, like tinker.
ENV HOME=/tmp

# Private photos live outside the code folder, in a volume PHP-FPM can write to.
RUN mkdir -p /var/www/private && chown www-data:www-data /var/www/private

# A new vendor volume (docker-compose.override.yml) copies this folder's owner, so Composer can write to it.
RUN mkdir -p /var/www/html/vendor && chown www-data:www-data /var/www/html/vendor
