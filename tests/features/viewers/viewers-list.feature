Feature: Everyone in my chat, in one list

  Background:
    Given I am signed in to Twitch

  @screen @60/list-filters-and-order @66/viewers-lists-and-filters
  Scenario: Everyone is listed with what I know about them
    Given it is "20 Dec 2026"
    And these people are on the Viewers page:
      | name       | your note        | roles  | first seen                          | last here   | streams | watch time | messages |
      | Kettle_Kat | Birthday 12 June | Friend | 3 Mar 2026                          | 20 Dec 2026 | 41      | 38 hours   | 1204     |
      | Rookwood   |                  |        | before dates were kept, 11 Jan 2026 | 18 Dec 2026 | 9       | 14 hours   | 3071     |
      | NewHere    |                  |        | 28 Dec 2025                         | 28 Dec 2025 | 1       | 25 minutes | 0        |
    When I open the Viewers page
    Then "All" says "3"
    And the list has:
      | Name       | Your note        | Roles  | First seen         | Last here   | Streams | Watch time | Messages |
      | Kettle_Kat | Birthday 12 June | Friend | 3 Mar 2026         | Today       | 41      | 38 h       | 1,204    |
      | Rookwood   | No note          | None   | before 11 Jan 2026 | 18 Dec      | 9       | 14 h       | 3,071    |
      | NewHere    | No note          | None   | 28 Dec 2025        | 28 Dec 2025 | 1       | 25 min     | 0        |
    And every date is on one line
    When I press "NewHere"
    Then NewHere's card has:
      | part     | says | under it      |
      | Messages | 0    | never chatted |

  @screen @viewers/list-filters
  Scenario Outline: Show only some of them: <filter>
    Given these people are on the Viewers page:
      | name       | your note        | note from ModMina | streams chatted in | messages |
      | Kettle_Kat | Birthday 12 June |                   | 2                  | 12       |
      | Rookwood   |                  |                   | 9                  | 40       |
      | NewHere    |                  |                   | 0                  | 0        |
      | SubSam     |                  | Loves copper      | 2                  | 5        |
    And I am on the Viewers page
    When I choose "<filter>"
    Then the list has:
      | Name  |
      | <who> |
    And "<filter>" says "1"

    Examples:
      | filter        | who        |
      | With a note   | Kettle_Kat |
      | Regulars only | Rookwood   |
      | Never chatted | NewHere    |
      | From mods     | SubSam     |

  @screen @viewers/find-a-viewer
  Scenario: Find somebody by role, by name or by note
    Given these people are on the Viewers page:
      | name       | your note        | roles  |
      | Kettle_Kat | Birthday 12 June | Friend |
      | Rookwood   |                  |        |
    And I am on the Viewers page
    When I choose "Friend" for "Role"
    Then the list has:
      | Name       |
      | Kettle_Kat |
    When I choose "Any role" for "Role"
    And I type "kettle" in "Find a name or note"
    Then the list has:
      | Name       |
      | Kettle_Kat |
    When I type "birthday" in "Find a name or note"
    Then the list has:
      | Name       |
      | Kettle_Kat |
    When I type "zebra" in "Find a name or note"
    Then the page says 'Nobody matches "zebra".'

  @screen @viewers/order-the-list
  Scenario Outline: Put the list in another order: <order>
    Given these people are on the Viewers page:
      | name       | first seen  | last here   | streams | watch time | messages |
      | Kettle_Kat | 15 Nov 2025 | 18 Dec 2026 | 20      | 5 hours    | 12       |
      | Rookwood   | 3 Mar 2026  | 15 Nov 2026 | 41      | 38 hours   | 40       |
      | SubSam     | 11 Jan 2026 | 20 Dec 2026 | 9       | 14 hours   | 1204     |
    And I am on the Viewers page
    When I set "Order" to "<order>"
    Then the list "Viewers" goes from "<first>" to "<last>"

    Examples:
      | order            | first      | last       |
      | Last here first  | SubSam     | Rookwood   |
      | Most watch time  | Rookwood   | Kettle_Kat |
      | Most messages    | SubSam     | Kettle_Kat |
      | Most streams     | Rookwood   | SubSam     |
      | First seen first | Kettle_Kat | Rookwood   |
      | A to Z           | Kettle_Kat | SubSam     |

  @screen @viewers/fifty-at-a-time
  Scenario: A long list comes fifty at a time
    Given 120 people are on the Viewers page
    When I open the Viewers page
    Then the list "Viewers" has 50 rows
    And the page says "50 of 120 shown"
    When I press "Show 50 more"
    Then the list "Viewers" has 100 rows
    When I scroll down
    Then "Find a name or note" is in view
    And "All" is in view
    And "First seen" is in view

  @screen @viewers/long-list-in-a-small-window
  Scenario: A long list in a small window
    Given 120 people are on the Viewers page
    When I open the Viewers page
    And the Studio is as small as it goes
    Then nothing is cut off
    And the keyboard reaches everything on the page

  @screen @60/small-window-larger-text
  Scenario: The Viewers page in a small window with larger text
    Given 120 people are on the Viewers page
    And the Studio is as small as it goes
    When I open the Appearance page
    And I choose "125%" for "Text size"
    And I open the Viewers page
    Then nothing is cut off
    And the keyboard reaches everything on the page
