Feature: Renaming, moving and deleting an animation of mine

  @core @10/copy-and-move-to-theme
  Scenario: What plays it goes on playing it, wherever it is and whatever it is called
    Given I have the animation "Party"
    And I have the command "!party", with:
      | what          | is          |
      | Animation     | Party       |
      | Reply in chat | Party time! |
    When I change the animation "Party" to have:
      | what   | is   |
      | Folder | Cosy |
    And I copy the animation "Hype burst" to the folder "Cosy"
    And ShowSteward restarts
    Then my animations are:
      | name              | folder |
      | Hype burst (mine) | Cosy   |
      | Party             | Cosy   |
    And the animation "Hype burst" is as I left it
    When Kettle_Kat says "!party" in chat
    Then the animation "Party" plays
    When I rename the animation "Party" to "Big party"
    And Kettle_Kat says "!party" in chat
    Then the animation "Big party" plays
    When I delete the animation "Big party"
    And Kettle_Kat says "!party" in chat
    Then there is no animation "Big party"
    And no animation plays
    And ShowSteward answers 1 time

  @core @animations/built-in-stays
  Scenario: A built-in animation can't be renamed, moved or deleted
    When I rename the animation "Hype burst" to "Mine"
    Then the animation "Hype burst" is as I left it
    When I change the animation "Hype burst" to have:
      | what   | is   |
      | Folder | Cosy |
    Then the animation "Hype burst" is as I left it
    When I delete the animation "Hype burst"
    Then the animation "Hype burst" is as I left it

  @screen @10/rename-yours @10/delete-says-what-plays
  Scenario: I am told what will stop playing it before I delete it
    Given I have the animation "Leaves"
    And these play the animation "Party":
      | what                      |
      | Follow                    |
      | !party                    |
      | the reward "Dance"        |
      | the timed message "Rules" |
      | the rule "Hello"          |
    And I have the folder "Base animations" open
    When I choose "Rename…" in the menu of "Party"
    And I type "" in "Name"
    Then I can't press "Rename"
    When I type "Big party" in "Name"
    And I press "Rename"
    Then I am told "Renamed to Big party"
    And "Big party" is chosen
    When I choose "Delete…" in the menu of "Big party"
    Then I am asked 'Delete "Big party"?'
    And these say:
      | what         | says                                                      |
      | Follow alert | Plays its theme's own animation again                     |
      | !party       | Stops playing an animation. Its chat reply still works    |
      | Dance        | Stops playing an animation. Everything else it does stays |
      | Rules        | Stops playing an animation. Its messages still post       |
      | Hello        | Stops playing an animation. Its other steps stay          |
    And the page says "This cannot be undone."
    When I press the key "Esc"
    And I choose "Delete…" in the menu of "Leaves"
    Then the page says "Nothing uses it."
    And "Big party" is in the list

  @core @animations/kept-for-another-profile
  Scenario: One that a profile I am not using plays is kept
    Given my profile "Minecraft", which isn't in use, plays the animation "Party"
    When I delete the animation "Party"
    Then I am told "This animation is used in 1 profile not in use (Minecraft), so it can't be deleted. Switch to it in Backups and moving and change what plays it first, so nothing breaks on stream."
    And the animation "Party" is as I left it

  @screen @animations/deleted-in-another-window
  Scenario: It was deleted while I had it open
    Given I have the animation "Party" open
    When the animation "Party" is deleted in another window
    Then the page says "This animation isn't here any more"
    And I can press "See the others"

  @screen @animations/move-copy-and-delete
  Scenario: Copy one to a theme, move one of mine there, and delete it
    Given I have the animation "Party"
    And I have the folder "Base animations" open
    When I press "Copy to a theme…" on "Hype burst"
    And I choose "Cosy"
    Then I am told "Copied to Cosy"
    When I choose "Move to…" in the menu of "Party"
    And I choose "Cosy"
    Then I am told "Party is in Cosy now"
    And "Party" isn't in the list
    When I open the folder "Cosy"
    Then "Party" is in the list
    And "Hype burst (mine)" is in the list
    When I choose "Delete…" in the menu of "Party"
    And I answer "Delete"
    Then I am told "Party deleted"
    And "Party" isn't in the list
