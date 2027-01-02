Feature: Roles of my own for the people in my chat

  Background:
    Given I am signed in to Twitch

  @screen @66/roles-made-and-renamed
  Scenario: Make a role, and see who has one
    Given I have these roles:
      | name   | colour |
      | Friend | teal   |
      | Artist | green  |
    And these people are on the Viewers page:
      | name       | roles  |
      | Kettle_Kat | Friend |
      | Rookwood   | Friend |
      | SubSam     |        |
    When I open the Viewers page
    Then the list "Your roles" has:
      | role   | people |
      | Friend | 2      |
      | Artist | 0      |
    When I press "New role"
    Then the keyboard is on "Called"
    And a colour that no role has is chosen
    When I type "Mates" in "Called"
    And I press "Make the role"
    Then I am told "Mates made. Give it to people from their card"
    And the list "Your roles" has:
      | role   | people |
      | Friend | 2      |
      | Artist | 0      |
      | Mates  | 0      |
    When I open the menu of "Friend"
    Then I can press:
      | button            |
      | Rename            |
      | Change the colour |
      | Delete the role   |
    When I press "Show who has it"
    Then the list has:
      | Name       |
      | Kettle_Kat |
      | Rookwood   |
    And "Role" is set to "Friend"

  @core @viewers/role-name-refused
  Scenario Outline: A name a role can't have: "<name>"
    Given I have the role "Friend"
    When I make the role "<name>"
    Then I am told "<words>"
    And my roles are:
      | name   |
      | Friend |

    Examples:
      | name   | words                                                                |
      | Friend | You already have a role called Friend. Two roles can't share a name. |
      | fRIEND | You already have a role called Friend. Two roles can't share a name. |
      |        | Give the role a name.                                                |

  @core @viewers/fifty-roles
  Scenario: I can have 50 roles
    Given I have 49 roles
    When I make the role "Mates"
    Then I have 50 roles
    When I make the role "Artist"
    Then I am told "You can have up to 50 roles."
    And there is no role "Artist"

  @core @66/delete-role
  Scenario: Rename a role, then delete it
    Given I have these roles:
      | name   | used by                                           |
      | Friend | the command !hug, the built-in command !watchtime |
    And Kettle_Kat is on the Viewers page
    And Kettle_Kat has the role "Friend"
    When I change the role "Friend" to have:
      | what   | is         |
      | Called | Old friend |
      | Colour | green      |
    Then Kettle_Kat has the role "Old friend"
    And the role "Old friend" has:
      | what   | is    |
      | Colour | green |
    And the role "Old friend" can use:
      | command    |
      | !hug       |
      | !watchtime |
    When I delete the role "Old friend"
    Then Kettle_Kat is on the Viewers page with:
      | what  | is   |
      | Roles | None |
    And no command is for a role that is gone

  @screen @66/roles-given-to-people
  Scenario: Give people roles, and take them off
    Given I have these roles:
      | name   |
      | Friend |
      | Artist |
    And Kettle_Kat has the role "Artist"
    And I am on the Viewers page
    When I choose "Change their roles" in the menu of "Kettle_Kat"
    And I choose "Friend"
    Then these are ticked:
      | what   |
      | Friend |
      | Artist |
    When I press "Done"
    And I open Kettle_Kat's card
    And I press "Take Friend off"
    Then Kettle_Kat's card has:
      | part       | says   |
      | Your roles | Artist |
    And the Studio says "Friend 0"
    When I choose "Friend" in the menu of "Add a role"
    Then Kettle_Kat's card has:
      | part       | says           |
      | Your roles | Friend, Artist |
    When I choose "New role…" in the menu of "Add a role"
    And I type "Mates" in "Called"
    And I press "Make the role"
    Then Kettle_Kat's card has:
      | part       | says                  |
      | Your roles | Friend, Artist, Mates |

  @screen @viewers/delete-role-question
  Scenario: Deleting a role says what it changes, and asks first
    Given I have these roles:
      | name   | people | used by                                 |
      | Friend | 3      | the command !hug, the rule Friends wave |
      | Artist | 0      | the built-in command !watchtime         |
    And I am on the Viewers page
    When I choose "Delete the role" in the menu of "Friend"
    Then I am asked "Delete the role Friend?"
    And the page says "It comes off the 3 people who have it, and out of Who can use it in 1 command (!hug), and out of 1 rule (Friends wave). Those commands and rules keep their other choices."
    When I answer "Keep it"
    Then the list "Your roles" has:
      | role   | people |
      | Friend | 3      |
      | Artist | 0      |
    When I choose "Delete the role" in the menu of "Artist"
    Then I am asked "Delete the role Artist?"
    And the page says "Nobody has it yet. It comes out of Who can use it in 1 command (!watchtime). Those commands keep their other choices."
    When I answer "Delete"
    Then I am told "Artist deleted"
    When I choose "Rename" in the menu of "Friend"
    And I type "Mates" in "Called"
    And I press "Save the role"
    Then the list "Your roles" has:
      | role  | people |
      | Mates | 3      |
