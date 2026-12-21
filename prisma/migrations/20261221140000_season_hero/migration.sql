-- Ảnh và dòng chữ lớn đầu trang chủ cho từng mùa
ALTER TABLE `season_themes` ADD COLUMN `heroTitle` VARCHAR(120) NULL, ADD COLUMN `heroImage` VARCHAR(200) NULL;
