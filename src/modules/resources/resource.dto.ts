import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { resourceCategories, resourceStatuses } from './resource.schema.js';

export class ResourceMediaView {
  @ApiProperty() mediaId!: string;
  @ApiProperty({ enum: ['image', 'video'] }) kind!: 'image' | 'video';
  @ApiProperty() alt!: string;
}

export class ResourceView {
  @ApiProperty() id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() title!: string;
  @ApiProperty() excerpt!: string;
  @ApiProperty({ enum: resourceCategories }) category!: string;
  @ApiProperty({ type: [String] }) tags!: string[];
  @ApiProperty({ type: [ResourceMediaView] }) media!: ResourceMediaView[];
  @ApiProperty({ enum: resourceStatuses }) status!: string;
  @ApiPropertyOptional({ format: 'date-time' }) publishedAt?: Date;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ format: 'date-time' }) updatedAt!: Date;
}

export class PublicResourcePage {
  @ApiProperty({ type: [ResourceView] }) items!: ResourceView[];
  @ApiProperty() page!: number;
  @ApiProperty() pageSize!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

export class CreateResourceDto {
  @ApiProperty({ minLength: 3, maxLength: 120 })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title!: string;

  @ApiProperty({ minLength: 10, maxLength: 500 })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  excerpt!: string;

  @ApiProperty({ enum: resourceCategories })
  @IsIn(resourceCategories)
  category!: (typeof resourceCategories)[number];

  @ApiProperty({ type: [String], maxItems: 12 })
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  tags!: string[];
}

export class UpdateResourceDto {
  @ApiPropertyOptional({ minLength: 3, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional({ minLength: 10, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  excerpt?: string;

  @ApiPropertyOptional({ enum: resourceCategories })
  @IsOptional()
  @IsIn(resourceCategories)
  category?: (typeof resourceCategories)[number];

  @ApiPropertyOptional({ type: [String], maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  tags?: string[];
}

export class PublishResourceDto {
  @ApiProperty({
    description: 'Attests that every depicted person is 18+, consented, and licensed.',
  })
  @IsBoolean()
  adultConsentConfirmed!: boolean;

  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class ArchiveResourceDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
