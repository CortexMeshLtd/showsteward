Feature: My own copy of an animation

  @core @10/copy-to-edit @11/from-one-you-have
  Scenario: A copy always has a name of its own
    Given I have the animation "Party"
    When I copy the animation "Hype burst"
    And I copy the animation "Party"
    Then my animations are:
      | name              | folder          |
      | Party (copy)      | Base animations |
      | Hype burst (mine) | Base animations |
      | Party             | Base animations |
    And the animation "Hype burst" is as I left it
    And the animation "Party" is as I left it
    When I copy the animation "Hype burst"
    Then the animation "Hype burst (mine 2)" has:
      | what   | is              |
      | Folder | Base animations |

  @screen @animations/copy-opens-in-the-editor
  Scenario: A copy opens, ready to change
    Given I have the animation "My text pop"
    And I have the folder "Base animations" open
    When I choose "Hype burst"
    And I press "Make a copy to edit"
    Then the animation "Hype burst (mine)" opens
    When I choose "Settings"
    Then "Sound" is set to "Airhorn"
    When I open the folder "Base animations"
    And I press "Add"
    And I choose "Start from one you have"
    And I choose "My text pop"
    Then the animation "My text pop (copy)" opens

  @screen @7a/edit-makes-copy @animations/edit-opens-the-studio
  Scenario: Changing a command's built-in animation changes a copy
    Given "!hype" plays the animation "Hype burst"
    And I have the command "!hype" open
    When I press "Edit the animation"
    Then I am told 'Made your own copy, "Hype burst (mine)"'
    And "!hype" plays the animation "Hype burst (mine)"
    And the animation "Hype burst (mine)" opens

  @by-hand @to-build @animations/studio-comes-to-the-front
  Scenario: The Studio comes to the front
    Given "!hype" plays the animation "Hype burst"
    And the Studio is behind the main window
    When I press "Edit the animation" on "!hype"
    Then the Studio is in front

  @core @animations/two-hundred-of-my-own
  Scenario: I can have 200 of my own
    Given I have 200 animations of my own
    When I copy the animation "Hype burst"
    Then I am told "Your library is full: it holds at most 200 animations of your own. Remove one you no longer use first."
    And I have 200 animations of my own

  @core @animations/moved-goes-with-the-theme
  Scenario: An animation in a theme's folder goes with that theme
    Given I have the theme "Autumn"
    And I have the animation "Party", with:
      | what   | is     |
      | Folder | Autumn |
    When I export the theme "Autumn" as a "Theme page"
    Then the file "autumn.showsteward.html" has:
      | what       | is    |
      | Animations | Party |
