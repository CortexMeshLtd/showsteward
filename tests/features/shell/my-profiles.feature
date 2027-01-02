Feature: More than one set-up, as profiles

  @screen @32b/new-profile @shell/controls-say-what-they-are @shell/export-starts-on-that-profile
  Scenario: I make a second profile and give it a name
    Given I have the profile "Main", with:
      | what     | is      |
      | Commands | 14      |
      | Alerts   | 9       |
      | Theme    | Marquee |
    When I open the Backups and moving page
    Then the page says "A profile is a complete set-up: alerts, commands, overlays, layouts, game layouts and hotkeys. Handy if you run two kinds of stream. Your Twitch sign-in and music library are shared between them."
    And "Main" is chosen
    And "Main" says "In use · 14 commands, 9 alerts, Marquee overlay"
    When I press "New profile"
    Then I am told "New profile made from your current set-up: New profile"
    And "New profile" is chosen
    And "New profile" says "In use · 14 commands, 9 alerts, Marquee overlay"
    When I press "Rename" on "New profile"
    And I type "Charity weekend" in "Name"
    And I answer "Rename"
    Then I am told "Renamed to Charity weekend"
    And a screen reader reads these buttons:
      | button                 |
      | Rename Main            |
      | Rename Charity weekend |
    When I press "Export" on "Main"
    Then "Save your set-up to a file" opens
    And "Profile" is set to "Main"
    And I can choose these for "Profile":
      | choice                   |
      | Main                     |
      | Charity weekend (in use) |

  @screen @32b/delete-profile
  Scenario: I change to another profile, and delete one I don't use
    Given I am not live
    And I have these profiles:
      | name            | in use |
      | Main            | no     |
      | Charity weekend | yes    |
      | Main 2          | no     |
    When I open the Backups and moving page
    And I choose "Main"
    Then I am told "Now using Main"
    And I am not asked anything
    And "Main" is chosen
    And "Main" has no button "Delete"
    When I press "Delete" on "Main 2"
    Then I am asked "Delete Main 2?"
    And the question says "The profile in use and the settings every profile shares stay as they are."
    When I answer "Cancel"
    Then "Main 2" is in the list
    When I press "Delete" on "Main 2"
    And I answer "Delete profile"
    Then I am told "Deleted Main 2"
    And "Main 2" isn't in the list

  @core @shell/profile-names @shell/twenty-profiles
  Scenario: Every profile has a name of its own, and there is room for 20
    Given I have 20 profiles
    And the profile "Charity weekend" is in use
    When I rename the profile "Main" to "Charity weekend"
    Then I am told "There is a profile called Charity weekend already. Choose another name."
    When I rename the profile "Main" to "charity WEEKEND"
    Then I am told "There is a profile called charity WEEKEND already. Choose another name."
    When I rename the profile "Main" to "Charity day"
    Then there is a profile "Charity day"
    When I make the profile "One more"
    Then I am told "You can keep up to 20 profiles. Delete one you don't use first."
    And I have 20 profiles
    And the profile "Charity weekend" is in use

  @core @32b/export-profile @shell/deleting-leaves-the-rest
  Scenario: I save a profile I am not using to a file, bring it in, and delete it
    Given I have the profile "Main"
    And the profile "Charity weekend" is in use
    And I have the counter "Charity total"
    And these are shared by every profile:
      | what              |
      | my Twitch sign-in |
      | my music          |
      | my chat filters   |
    When I save the profile "Main" to the file "Main"
    And I import the file "Main"
    Then there is a profile "Main 2"
    And the profile "Main 2" has no counter "Charity total"
    And the profile "Charity weekend" is in use
    When I delete the profile "Main"
    Then there is no profile "Main"
    And the profile "Charity weekend" is as I left it
    And what every profile shares is as I left it

  @core @shell/files-of-another-profile-are-safe
  Scenario: What another profile uses can't be deleted by mistake
    Given the profile "Charity weekend" is in use
    And only the profile "Main" uses:
      | what                   | in                    |
      | the sound Chime        | the command !chime    |
      | the animation Confetti | the command !confetti |
    When I delete the sound "Chime"
    Then I am told that "Main" uses it
    When I delete the animation "Confetti"
    Then I am told that "Main" uses it
    When I switch to the profile "Main"
    And I say "!chime" in chat
    Then viewers can hear "Chime"
    When I test the command "!confetti"
    Then the animation "Confetti" plays
