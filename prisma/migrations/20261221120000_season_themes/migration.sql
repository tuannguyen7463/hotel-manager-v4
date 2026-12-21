-- Giao diện theo mùa / ngày lễ
CREATE TABLE `season_themes` (
    `key` VARCHAR(30) NOT NULL,
    `startMd` VARCHAR(5) NOT NULL,
    `endMd` VARCHAR(5) NOT NULL,
    `isEnabled` BOOLEAN NOT NULL DEFAULT true,
    `greeting` VARCHAR(200) NOT NULL,
    `linkLabel` VARCHAR(40) NOT NULL,
    `linkHref` VARCHAR(100) NOT NULL,
    `effects` BOOLEAN NOT NULL DEFAULT true,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Cài đặt chung dạng khóa/giá trị
CREATE TABLE `site_settings` (
    `key` VARCHAR(50) NOT NULL,
    `value` VARCHAR(255) NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
