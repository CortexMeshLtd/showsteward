Feature: Locking my backups with a password

  @screen @84/password-lock @setup/lock-password-checked @setup/changing-password-not-warned-again
  Scenario: Locking them warns me once, and changing the password doesn't again
    Given backups are made "after each stream"
    And I am on the Backups and moving page
    When I turn on "Lock with a password"
    Then the page says:
      | words                                                                                                                      |
      | If you forget this password, nobody can open these backups, us included.                                                   |
      | Write it down somewhere safe.                                                                                              |
      | It is stored locally on your computer so backups can be made while you're away, and we have no access to it.               |
    When I fill in:
      | box           | words   |
      | Password      | seven77 |
      | Type it again  | seven77 |
    Then the page says "At least 8 characters, please."
    And I can't press "Lock backups"
    When I fill in:
      | box           | words      |
      | Password      | eightlong8 |
      | Type it again  | eightlong9 |
    Then the page says "The two aren't the same."
    And I can't press "Lock backups"
    When I type "eightlong8" in "Type it again"
    And I press "Lock backups"
    Then "Lock with a password" is on
    When I press "Change password"
    Then the page says:
      | words         |
      | New password  |
      | Type it again |
    And the page has no "If you forget this password, nobody can open these backups, us included."

  @screen @setup/stop-locking-asks
  Scenario: Stopping asks first
    Given backups are made "after each stream"
    And my backups are locked with "eightlong8"
    And I am on the Backups and moving page
    When I turn off "Lock with a password"
    Then I am asked "Stop locking backups?"
    And the page says "anyone who can open the folder can read your viewers' names and your notes on them"
    And I can press:
      | button        |
      | Stop locking  |
      | Keep the lock |
    When I answer "Keep the lock"
    Then "Lock with a password" is on

  @core @84/stop-locking @setup/locked-copy-stays-shut @setup/changed-password-new-copies-only
  Scenario: Each backup opens only with the password it was made with
    Given my backups are locked with "eightlong8"
    When I press "Back up now"
    Then the backups open with:
      | password   |
      | eightlong8 |
    When I lock my backups with "eightlong9"
    And I press "Back up now"
    Then the backups open with:
      | password   |
      | eightlong8 |
      | eightlong9 |
    When I turn off "Lock with a password"
    And I press "Back up now"
    Then the backups open with:
      | password              |
      | eightlong8            |
      | eightlong9            |
      | none, in any zip tool |

  @core @setup/no-safe-place-for-the-password
  Scenario: This computer can't keep the password safe
    Given this computer's secure store isn't working
    When I lock my backups with "eightlong8"
    Then I am told "This computer's secure store isn't working, so the password can't be kept. New backups stay unlocked."

  @core @setup/lock-password-gone
  Scenario: No unlocked backup is made when the password has gone from this computer
    Given it is "Monday 12:00"
    And backups are made "every day at 04:00"
    And my backups are locked with "eightlong8"
    And the password has gone from this computer's secure store
    When it is "Tuesday 04:00"
    Then no backup is made
    And I am told "The password isn't in this computer's secure store. Set it again on Backups and moving"
