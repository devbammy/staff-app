import React from 'react';
import styles from './multiSelect.module.scss';

const MultiSelect = ({ options, value, onChange, labelKey = 'name' }) => {
  const toggleValue = (id) => {
    if (value.includes(id)) {
      onChange(value.filter((v) => v !== id));
    } else {
      onChange([...value, id]);
    }
  };

  // Helper to get initials for the avatar
  const getInitials = (name) => {
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className={styles.multiSelectContainer}>
      <div className={styles.stats}>
        Selected: <span>{value.length} members</span>
      </div>
      <div className={styles.optionsGrid}>
        {options.map((opt) => {
          const isSelected = value.includes(opt._id);
          return (
            <div
              key={opt._id}
              className={`${styles.optionItem} ${isSelected ? styles.selected : ''}`}
              onClick={() => toggleValue(opt._id)}
            >
              <div className={styles.avatar}>{getInitials(opt[labelKey])}</div>
              <span className={styles.name}>{opt[labelKey]}</span>
              <div className={styles.checkboxWrapper}>
                <div
                  className={`${styles.customCheck} ${isSelected ? styles.checked : ''}`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default MultiSelect;
